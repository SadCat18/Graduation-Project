package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.skatehub.board.BoardCalculationService.REQUIRED;
import static com.skatehub.board.BoardCalculationService.bad;
import static com.skatehub.board.BoardCalculationService.fields;
import static com.skatehub.board.BoardDatasetValidator.text;
import static com.skatehub.board.BoardDatasetValidator.stableKey;

/** Bounded, diverse guided assembly search. The existing Board evaluator remains the authority on fit and pricing. */
@Service
@RequiredArgsConstructor
public class StudioRecommendationService {
    static final int CORE_LIMIT = 72;
    static final int EVALUATION_LIMIT = 288;
    private static final int CORE_SLOT_LIMIT = 24, ACCESSORY_SLOT_LIMIT = 6, OPTIONS_PER_CORE = 8;
    private static final List<String> CATEGORIES = List.of("DECK", "TRUCK", "WHEEL", "BEARING", "GRIP", "HARDWARE", "RISER");
    private static final Set<String> SURFACES = Set.of("SMOOTH", "ROUGH", "MIXED");
    private static final Set<String> FEASIBLE = Set.of("VERIFIED", "REFERENCE_ESTIMATE");
    private final BoardCatalogService catalog;
    private final BoardCalculationService calculation;
    private final BoardDatasetValidator json;

    private record Request(ObjectNode demand, String purpose, String surface, Long budget, Map<String,String> locked) {}
    private record Pick(String category, String key, String productKey, JsonNode data, JsonNode product, Long price, int fit) {
        boolean present() { return data != null; }
        Pick withFit(int value) { return new Pick(category,key,productKey,data,product,price,value); }
    }
    private record Amount(int unknown, long subtotal, boolean overflow) {
        static Amount of(Collection<Pick> picks) {
            int missing = 0; long sum = 0; boolean overflow = false;
            for (Pick pick : picks) {
                if (pick.price == null) { missing++; continue; }
                if (Long.MAX_VALUE - sum < pick.price) { sum = Long.MAX_VALUE; overflow = true; }
                else sum += pick.price;
            }
            return new Amount(missing, sum, overflow);
        }
        int budgetGroup(Long budget) {
            if (overflow || budget != null && subtotal > budget) return 2;
            return unknown == 0 ? 0 : 1;
        }
    }
    private record Context(Request request, JsonNode data, Map<String,JsonNode> products, Map<String,JsonNode> variants,
                           Instant now, Map<String,List<Pick>> pools, Set<String> missing) {}
    private record Core(Pick deck, Pick truck, Pick wheel, Amount amount, int fit, int fitEvidence, BigDecimal axleGap) {
        List<Pick> parts() { return List.of(deck, truck, wheel); }
        String id() { return deck.key + ":" + truck.key + ":" + wheel.key; }
    }
    private record Trial(Core core, List<Pick> parts, Amount amount, int physicalEvidence) {
        String id() { return parts.stream().map(Pick::key).collect(Collectors.joining(":")); }
    }
    private record Evaluated(Trial trial, ObjectNode value) {
        boolean feasible() { return value.hasNonNull("totalCents") && FEASIBLE.contains(text(value,"validationState")); }
    }

    public ObjectNode recommend(JsonNode input) {
        Request request = request(input);
        JsonNode snapshot = catalog.calculationCatalog();
        String version = snapshot.path("catalogVersion").asText();
        ObjectNode response = json.object().put("state","INSUFFICIENT_DATA").put("catalogVersion",version)
                .put("surface",request.surface).put("evaluatedCount",0).put("evaluationLimit",EVALUATION_LIMIT)
                .put("searchTruncated",false).put("searchScope","REVIEWED_CATALOG_SAMPLE")
                .putNull("minimumFeasiblePlan").putNull("shortfallCents");
        ObjectNode locks = json.object(); request.locked.forEach(locks::put);
        response.set("lockedSelection",locks);
        response.set("demand",request.demand);
        response.set("alternatives",json.array());
        response.set("missing",json.array());
        Context context = context(request,snapshot);
        if (context.missing.stream().anyMatch(code -> code.contains(":LOCKED_")))
            return result(response,"NO_MATCH",context.missing);
        if (context.pools.values().stream().noneMatch(picks -> picks.stream().anyMatch(Pick::present)))
            return result(response,"INSUFFICIENT_DATA",context.missing);
        boolean[] truncated = {false};
        Map<String,List<Pick>> shortlist = new LinkedHashMap<>();
        for (String category : CATEGORIES) {
            List<Pick> pool=context.pools.get(category);
            int limit=CATEGORIES.indexOf(category)<3?CORE_SLOT_LIMIT:ACCESSORY_SLOT_LIMIT;
            List<Pick> picks=shortlist(pool,limit);
            int originalSize = picks.size();
            if ("RISER".equals(category)&&!request.locked.containsKey("RISER")) {
                picks = new ArrayList<>(picks.stream().filter(Pick::present).toList());
                picks.add(0,absent("RISER"));
            }
            shortlist.put(category,picks);
            truncated[0] |= originalSize<pool.size();
        }
        List<Core> ranked = coreCandidates(context,shortlist);
        List<Core> cores = diversify(ranked,request,CORE_LIMIT);
        truncated[0] |= cores.size()<ranked.size();
        List<List<Trial>> trials = new ArrayList<>();
        for (Core core : cores) trials.add(installations(context,core,shortlist,truncated));

        // Complete one pass over distinct deck/truck/wheel cores before investigating deeper accessory choices.
        List<Evaluated> evaluated = new ArrayList<>();
        int pendingTrials=trials.stream().mapToInt(List::size).sum(), attempted=0;
        for (int lane=0;lane<OPTIONS_PER_CORE&&attempted<EVALUATION_LIMIT;lane++) {
            for (List<Trial> choices : trials) if (lane<choices.size()) {
                if(attempted>=EVALUATION_LIMIT)break;
                Trial trial=choices.get(lane);attempted++;
                if(trial.amount.overflow) {context.missing.add("PRICE_OVERFLOW");continue;}
                evaluated.add(new Evaluated(trial,calculation.evaluateAt(request.demand,selection(trial),snapshot,context.now)));
            }
        }
        response.put("evaluatedCount",evaluated.size()).put("searchTruncated",truncated[0]||attempted<pendingTrials);
        Comparator<Evaluated> finalOrder=Comparator
                .comparingInt((Evaluated item)->item.trial.core.fit).reversed()
                .thenComparing(Comparator.comparingInt((Evaluated item)->item.value.path("purposeScore").asInt()).reversed())
                .thenComparing(Comparator.comparingInt((Evaluated item)->item.trial.physicalEvidence).reversed())
                .thenComparingLong(item->item.value.path("knownSubtotalCents").asLong())
                .thenComparing(item->item.trial.id());
        List<Evaluated> feasible=evaluated.stream().filter(Evaluated::feasible).toList();
        List<Evaluated> within=feasible.stream().filter(item->request.budget==null||item.value.path("totalCents").asLong()<=request.budget)
                .sorted(finalOrder).toList();
        if(!within.isEmpty()) {
            alternatives(response,within,request.budget);
            return result(response,"OK",context.missing);
        }
        if(!feasible.isEmpty()) {
            Evaluated cheapest=feasible.stream().min(Comparator
                    .comparingLong((Evaluated item)->item.value.path("totalCents").asLong()).thenComparing(finalOrder)).orElseThrow();
            response.set("minimumFeasiblePlan",alternative(cheapest,request.budget));
            response.put("shortfallCents",cheapest.value.path("totalCents").longValue()-request.budget);
            return result(response,"BUDGET_INSUFFICIENT",context.missing);
        }
        List<Evaluated> provisional=evaluated.stream().filter(item->"INSUFFICIENT_DATA".equals(text(item.value,"validationState")))
                .sorted(Comparator.comparingInt((Evaluated item)->item.trial.amount.budgetGroup(request.budget))
                        .thenComparingInt(item->item.trial.amount.unknown).thenComparing(finalOrder)).toList();
        if(!provisional.isEmpty()) {
            List<Evaluated> choices=alternatives(response,provisional,request.budget);
            for (Evaluated item:choices) {
                for(JsonNode issue:item.value.path("missing"))context.missing.add(issue.asText());
                for(JsonNode check:item.value.path("checks"))if("INSUFFICIENT_DATA".equals(text(check,"state")))
                    context.missing.add("FIT:"+check.path("type").asText());
            }
            return result(response,"INSUFFICIENT_DATA",context.missing);
        }
        if(evaluated.isEmpty()&&!context.missing.isEmpty())return result(response,"INSUFFICIENT_DATA",context.missing);
        context.missing.add(request.locked.isEmpty()?"NO_COMPATIBLE_ASSEMBLY":"LOCKED_PARTS_NO_COMPATIBLE_ASSEMBLY");
        return result(response,"NO_MATCH",context.missing);
    }

    private Request request(JsonNode input) {
        fields(input,"budgetCents purpose surface lockedSelection");
        String purpose=text(input,"purpose"),surface=text(input,"surface");
        if(input.hasNonNull("surface")&&(surface==null||!SURFACES.contains(surface)))bad("路面类型无效");
        if(surface==null)surface="MIXED";
        ObjectNode d=json.object().put("purpose",purpose).put("preference","ROUGH".equals(surface)?"COMFORT":"UNSURE")
                .put("recommendationType","ASSEMBLY").put("pricingPolicy","KNOWN_PACKAGES").put("studioSurface",surface);
        d.set("budgetCents",input.has("budgetCents")?input.get("budgetCents"):NullNode.getInstance());
        ObjectNode demand=calculation.demand(d);
        Long budget=demand.hasNonNull("budgetCents")?demand.path("budgetCents").longValue():null;
        Map<String,String> locked=new TreeMap<>();
        if(input.has("lockedSelection")) {
            JsonNode values=input.get("lockedSelection");
            if(!values.isObject()||values.size()>CATEGORIES.size())bad("锁定配件格式无效");
            values.fields().forEachRemaining(entry->{
                if(!CATEGORIES.contains(entry.getKey())||!entry.getValue().isTextual()||!stableKey(entry.getValue().asText()))bad("锁定配件类别或编号无效");
                locked.put(entry.getKey(),entry.getValue().asText());
            });
        }
        return new Request(demand,purpose,surface,budget,Collections.unmodifiableMap(locked));
    }

    private Context context(Request request,JsonNode data) {
        Map<String,JsonNode> products=index(data.path("products")),variants=index(data.path("variants"));
        Map<String,List<JsonNode>> quotes=new HashMap<>();
        for(JsonNode quote:data.path("quotes"))quotes.computeIfAbsent(text(quote,"sourceProductKey"),ignored->new ArrayList<>()).add(quote);
        Map<String,List<Pick>> pools=new LinkedHashMap<>();
        for(String category:CATEGORIES)pools.put(category,new ArrayList<>());
        Instant now=calculation.calculationTime();
        for(JsonNode variant:variants.values()) {
            JsonNode product=products.get(text(variant,"productKey"));
            if(!calculation.enabled(variant)||!calculation.enabled(product)||variant.path("historicalOnly").asBoolean())continue;
            String category=text(product,"category"),key=text(variant,"key");
            if(!pools.containsKey(category))continue;
            String required=request.locked.get(category);
            if(required!=null&&!required.equals(key))continue;
            String productKey=text(product,"key");
            var price=calculation.studioLinePrice(variant,category,quotes.getOrDefault(productKey,List.of()),now);
            pools.get(category).add(new Pick(category,key,productKey,variant,product,price.isPresent()?price.getAsLong():null,tagFit(product,request.purpose)));
        }
        List<Pick> wheels=pools.get("WHEEL");
        pools.put("WHEEL",wheelPreference(wheels,request));
        Set<String> missing=new TreeSet<>();
        for(String category:CATEGORIES)if(pools.get(category).isEmpty()) {
            if(request.locked.containsKey(category))missing.add(category+":LOCKED_UNAVAILABLE");
            else if(REQUIRED.contains(category))missing.add(category+":MISSING_COMPONENT");
            pools.put(category,List.of(absent(category)));
        }
        return new Context(request,data,products,variants,now,pools,missing);
    }

    private static Map<String,JsonNode> index(JsonNode rows) {
        Map<String,JsonNode> map=new TreeMap<>();
        for(JsonNode row:rows)if(text(row,"key")!=null)map.put(text(row,"key"),row);
        return map;
    }

    private static int tagFit(JsonNode product,String purpose) {
        Set<String> preferred=switch(purpose) {
            case "ACTION" -> Set.of("街式","街道","动作","滑板场","道具","抛台");
            case "CRUISE" -> Set.of("刷街","巡航","通勤","代步","日常滑行");
            default -> Set.of("综合","全能","混合","通用");
        };
        for(JsonNode tag:product.path("suitabilityTags"))if(preferred.stream().anyMatch(word->tag.asText().contains(word)))return 12;
        return 0;
    }

    /** Only relative preferences among observed dimensions; not thresholds or compatibility checks. */
    private static List<Pick> wheelPreference(List<Pick> wheels,Request request) {
        int direction=switch(request.surface){case "ROUGH"->1;case "SMOOTH"->-1;default->"CRUISE".equals(request.purpose)?1:"ACTION".equals(request.purpose)?-1:0;};
        if(direction==0||wheels.size()<2)return wheels;
        List<BigDecimal> sizes=observations(wheels,w->number(w,"diameterMm"));
        // A and B durometers are not numerically interchangeable. Unknown or B keeps no A-scale score.
        List<BigDecimal> aHardness=observations(wheels,StudioRecommendationService::hardnessA);
        List<Pick> ranked=new ArrayList<>();
        for(Pick wheel:wheels)ranked.add(wheel.withFit(wheel.fit+
                rank(sizes,number(wheel,"diameterMm"),direction)+rank(aHardness,hardnessA(wheel),-direction)));
        return ranked;
    }

    private static List<BigDecimal> observations(List<Pick> picks, Function<Pick,BigDecimal> measurement) {
        TreeSet<BigDecimal> values=new TreeSet<>();
        for(Pick candidate:picks) {BigDecimal value=measurement.apply(candidate);if(value!=null)values.add(value);}
        return new ArrayList<>(values);
    }
    private static int rank(List<BigDecimal> values,BigDecimal value,int direction) {
        if(value==null||values.size()<2)return 0;
        int i=Collections.binarySearch(values,value);
        return 1+6*(direction>0?i:values.size()-1-i)/(values.size()-1);
    }
    private static BigDecimal hardnessA(Pick wheel) {
        return wheel.present()&&"A".equals(text(wheel.data.path("specs"),"hardnessScale"))?number(wheel,"hardnessValue"):null;
    }

    private static Comparator<Pick> byValue() {
        return Comparator.comparing(Pick::price, Comparator.nullsLast(Long::compareTo))
                .thenComparing(Comparator.comparingInt(Pick::fit).reversed()).thenComparing(Pick::key);
    }
    private static List<Pick> shortlist(List<Pick> pool,int limit) {
        Comparator<Pick> rank=Comparator.comparingInt(Pick::fit).reversed().thenComparing(byValue());
        List<Pick> preferred=pool.stream().sorted(rank).toList(), byPrice=pool.stream().sorted(byValue()).toList();
        Set<String> seenFamilies=new HashSet<>();
        List<Pick> diverse=preferred.stream().filter(item->seenFamilies.add(item.productKey)).toList();
        Map<String,Pick> out=new LinkedHashMap<>();
        List<List<Pick>> tracks=List.of(preferred,byPrice,diverse);
        for(int i=0;i<pool.size()&&out.size()<limit;i++)for(List<Pick> track:tracks)
            if(i<track.size()&&out.size()<limit)out.putIfAbsent(track.get(i).key,track.get(i));
        return new ArrayList<>(out.values());
    }

    private List<Core> coreCandidates(Context context,Map<String,List<Pick>> shortlist) {
        List<Core> result=new ArrayList<>();
        for(Pick deck:shortlist.get("DECK"))for(Pick truck:shortlist.get("TRUCK")) {
            String fit=deck.present()&&truck.present()?calculation.studioRuleState(context.data,context.products,context.variants,
                    actual(List.of(deck,truck)),"DECK_TRUCK_FIT"):"INSUFFICIENT_DATA";
            BigDecimal deckWidth=number(deck,"widthInch"),axleWidth=number(truck,"axleWidthInch");
            BigDecimal axleGap=deckWidth!=null&&axleWidth!=null?deckWidth.subtract(axleWidth).abs():null;
            for(Pick wheel:shortlist.get("WHEEL"))result.add(new Core(deck,truck,wheel,Amount.of(List.of(deck,truck,wheel)),
                    deck.fit+truck.fit+wheel.fit,evidence(fit),axleGap));
        }
        result.sort(coreOrder(context.request.budget));
        return result;
    }
    private static Comparator<Core> coreOrder(Long budget) {
        return Comparator.comparingInt((Core core)->core.fitEvidence<0?1:0)
                .thenComparingInt(core->core.amount.budgetGroup(budget))
                .thenComparingInt(core->core.amount.unknown)
                .thenComparing(Comparator.comparingInt(Core::fitEvidence).reversed())
                .thenComparing(Comparator.comparingInt(Core::fit).reversed())
                .thenComparing(Core::axleGap,Comparator.nullsLast(BigDecimal::compareTo))
                .thenComparingLong(core->core.amount.subtotal).thenComparing(Core::id);
    }
    private static List<Core> diversify(List<Core> ranked,Request request,int limit) {
        Comparator<Core> cheap=Comparator.comparingInt((Core core)->core.fitEvidence<0?1:0)
                .thenComparingInt(core->core.amount.budgetGroup(request.budget))
                .thenComparingInt(core->core.amount.unknown).thenComparingLong(core->core.amount.subtotal)
                .thenComparing(coreOrder(request.budget));
        Map<String,Core> out=new LinkedHashMap<>();
        List<List<Core>> tracks=new ArrayList<>(List.of(ranked,ranked.stream().sorted(cheap).toList()));
        for(Function<Core,String> identity:List.<Function<Core,String>>of(core->core.deck.key,core->core.truck.key,core->core.wheel.key)) {
            Set<String> seen=new HashSet<>();
            tracks.add(ranked.stream().filter(core->seen.add(identity.apply(core))).toList());
        }
        for(int i=0;i<ranked.size()&&out.size()<limit;i++)for(List<Core> track:tracks)
            if(i<track.size()&&out.size()<limit)out.putIfAbsent(track.get(i).id(),track.get(i));
        return new ArrayList<>(out.values());
    }

    private List<Trial> installations(Context context,Core core,Map<String,List<Pick>> shortlist,boolean[] truncated) {
        List<Trial> trials=new ArrayList<>();
        for(Pick riser:shortlist.get("RISER"))for(Pick hardware:shortlist.get("HARDWARE")) {
            Map<String,JsonNode> scoped=actual(List.of(core.deck,core.truck,core.wheel,riser,hardware));
            int installs=0;
            for(String type:List.of("WHEEL_TRUCK_RISER","RISER_HARDWARE_LENGTH"))
                installs+=evidence(calculation.studioRuleState(context.data,context.products,context.variants,scoped,type));
            for(Pick grip:shortlist.get("GRIP"))for(Pick bearing:shortlist.get("BEARING")) {
                List<Pick> parts=List.of(core.deck,core.truck,core.wheel,bearing,grip,hardware,riser);
                trials.add(new Trial(core,parts,Amount.of(parts),core.fitEvidence+installs+gripEvidence(grip,core.deck)));
            }
        }
        Comparator<Trial> ordering=Comparator.comparingInt((Trial t)->t.physicalEvidence<0?1:0)
                .thenComparingInt(t->t.amount.budgetGroup(context.request.budget))
                .thenComparingInt(t->t.amount.unknown)
                .thenComparing(Comparator.comparingInt(Trial::physicalEvidence).reversed())
                .thenComparingLong(t->t.amount.subtotal).thenComparing(Trial::id);
        trials.sort(ordering);
        truncated[0]|=trials.size()>OPTIONS_PER_CORE;
        return trials.subList(0,Math.min(OPTIONS_PER_CORE,trials.size()));
    }

    private static Pick absent(String category) {return new Pick(category,"","",null,null,"RISER".equals(category)?0L:null,0);}
    private static Map<String,JsonNode> actual(List<Pick> picks) {
        Map<String,JsonNode> actual=new HashMap<>();
        for(Pick item:picks)if(item.present())actual.put(item.category,item.data);
        return actual;
    }
    private static BigDecimal number(Pick item,String spec) {
        if(!item.present())return null;
        JsonNode value=item.data.path("specs").path(spec);
        return value.isNumber()?value.decimalValue():null;
    }
    private static int gripEvidence(Pick grip,Pick deck) {
        BigDecimal gw=number(grip,"widthInch"),gl=number(grip,"lengthInch"),dw=number(deck,"widthInch"),dl=number(deck,"lengthInch");
        if(gw==null||gl==null||dw==null||dl==null)return 0;
        return gw.compareTo(dw)>=0&&gl.compareTo(dl)>=0?1:-4;
    }
    private static int evidence(String state) {
        return switch(state){case "PASS","RECORDED_COMPATIBLE"->2;case "INCOMPATIBLE"->-8;default->0;};
    }

    private ObjectNode selection(Trial trial) {
        ArrayNode items=json.array();
        for(Pick part:trial.parts)if(part.present())items.add(json.object().put("category",part.category).put("variantKey",part.key));
        return calculation.selection(json.object().put("kind","ASSEMBLY").putNull("templateKey").set("items",items));
    }
    private List<Evaluated> alternatives(ObjectNode response,List<Evaluated> ranked,Long budget) {
        List<Evaluated> chosen=new ArrayList<>();
        Set<String> cores=new HashSet<>(), tickets=new HashSet<>();
        for(Evaluated item:ranked)if(chosen.size()<3&&cores.add(item.trial.core.id())&&tickets.add(item.trial.id()))chosen.add(item);
        for(Evaluated item:ranked)if(chosen.size()<3&&tickets.add(item.trial.id()))chosen.add(item);
        ArrayNode out=response.withArray("alternatives");
        chosen.forEach(item->out.add(alternative(item,budget)));
        return chosen;
    }
    private ObjectNode alternative(Evaluated result,Long budget) {
        ObjectNode map=json.object();
        for(Pick part:result.trial.parts)if(part.present())map.put(part.category,part.key);
        String budgetStatus=!result.feasible()?"UNCONFIRMED":budget==null?"NOT_SET":
                result.value.path("totalCents").longValue()<=budget?"WITHIN_BUDGET":"OVER_BUDGET";
        ObjectNode item=json.object().put("tentative",!result.feasible()).put("budgetStatus",budgetStatus);
        item.set("selection",map);
        item.set("evaluation",calculation.publicView(result.value));
        return item;
    }
    private ObjectNode result(ObjectNode response,String state,Set<String> missing) {
        ArrayNode issues=response.withArray("missing");missing.forEach(issues::add);
        return response.put("state",state);
    }
}
