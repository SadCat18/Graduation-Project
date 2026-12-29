import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { boardApi } from '../api/board'
import { studioApi } from '../api/studio'
import { itemName } from '../board/presentation'
import { storeContinuation } from '../board/state'
import { getAuthChangedEventName, getToken } from '../utils/auth'
import { categories, demoSelection, studyParts, studioLabels, variantKeyValid } from './studioDemo'
import { beginBrowseDraft, takeBrowseDraft } from './studioBrowseSession'
import { packageSelection, readBuild, readDemandQuery, recipePath, studioPath, variantItem } from './studioRecipe'

const defaultDemand = () => ({budgetCents:null,purpose:'BALANCED',surface:'MIXED',preference:null})
const sessionKey='skate_board_studio_login_draft_v1'
const maximumAge=15*60*1000
const viewList=['assembled','top','exploded','side']
const purposes=['BALANCED','ACTION','CRUISE']
const surfaces=['SMOOTH','ROUGH','MIXED']
const preferences=['EASY_START','COMFORT','VALUE','UNSURE']
const checkedBudget = value => Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000_000 ? value : null
const demandBody = input => ({budgetCents:checkedBudget(input.budgetCents),purpose:input.purpose,
  preference:input.preference || (input.surface==='ROUGH' ? 'COMFORT' : 'UNSURE'), recommendationType:'ASSEMBLY',pricingPolicy:'KNOWN_PACKAGES',studioSurface:input.surface})
const fallback = (kind, key) => studyParts[kind].find(row => row.key === key)
const isOfficialReference = item => item?.referenceOnly === true
const validBuild = value => value && typeof value==='object' && !Array.isArray(value)
const safeText = (msg, otherwise) => typeof msg==='string' && msg.length <= 160 && /[一-龥]/.test(msg)
  && !/https?:|(?:[a-zA-Z0-9]+[-_]){2,}|[A-Z_]{5,}|[<>]/.test(msg) ? msg : otherwise

export function useBoardStudio() {
  const route=useRoute(),router=useRouter()
  const selection=ref(demoSelection()), view=ref('assembled'), activeCategory=ref('TRUCK')
  const lockedCategories=ref(new Set()), buildName=ref('我的街式搭配'),status=ref('demo')
  const message=ref(''),actionError=ref(''),evaluation=ref(null),evaluationLoading=ref(false)
  const guidedState=ref(''),guidedResults=ref([]),guidedMeta=ref(null),guidedLoading=ref(false), guidedError=ref('')
  const opening=ref(false), saving=ref(false),savedPlan=ref(null),demand=ref(defaultDemand())
  const demoCandidates=ref(studyParts)
  const history=ref([]),canUndo=computed(()=>history.value.length>0)
  let calcEpoch=0, guideEpoch=0, loadEpoch=0, task=0, alive=true, lastIdentity=getToken()
  let confirmSaveVersion='', savedFingerprint=''

  function storeSnapshot() {
    history.value=[...history.value.slice(-34),{ selection:{...selection.value}, locked:new Set(lockedCategories.value),
      status:status.value,name:buildName.value,demand:{...demand.value} }]
  }
  function invalidateEditing({clearGuide=true}={}) {
    ++guideEpoch
    if (clearGuide) { guidedResults.value=[]; guidedState.value=''; guidedMeta.value=null; guidedError.value='' }
    guidedLoading.value=false; savedPlan.value=null; actionError.value=''; confirmSaveVersion=''
  }
  function setView(next) { if (viewList.includes(next)) view.value=next }
  function setActiveCategory(category) { if (categories.includes(category)) activeCategory.value=category }
  function beginEditing() {
    if (status.value === 'editing') return
    status.value='editing'
    void populateExampleData()
  }
  function setPart(category, part) {
    if (!categories.includes(category) || !variantKeyValid(part?.key) || part.category && part.category!==category ||
      part.active===false || part.historicalOnly || lockedCategories.value.has(category) || saving.value) return false
    if (selection.value[category]?.key===part.key) {
      if (isOfficialReference(selection.value[category])&&!isOfficialReference(part)&&!part.demo)
        selection.value={...selection.value,[category]:{...part,category}}
      return true
    }
    storeSnapshot(); invalidateEditing()
    selection.value={...selection.value,[category]:{ ...part, category }}
    beginEditing()
    activeCategory.value=category; message.value=`已换上${studioLabels[category]}`
    return true
  }
  function removePart(category) {
    if (!selection.value[category] || lockedCategories.value.has(category) || saving.value) return false
    storeSnapshot(); invalidateEditing()
    const next={...selection.value}; delete next[category]
    selection.value=next; beginEditing(); message.value=`已移除${studioLabels[category]}。`; return true
  }
  function toggleLock(category) {
    if (!selection.value[category] || saving.value) return false
    storeSnapshot(); invalidateEditing()
    const keys=new Set(lockedCategories.value)
    if(keys.has(category)) keys.delete(category); else keys.add(category)
    lockedCategories.value=keys
    message.value=keys.has(category)?`${studioLabels[category]}已锁定，推荐不会替换它。`:`${studioLabels[category]}已解锁。`
    return true
  }
  function undo() {
    if (!canUndo.value || saving.value) return false
    const previous=history.value.at(-1);history.value=history.value.slice(0,-1);invalidateEditing()
    selection.value=previous.selection;lockedCategories.value=previous.locked;status.value=previous.status
    buildName.value=previous.name;demand.value=previous.demand;message.value='已撤销上一步。'
    return true
  }
  function reset() {
    if (saving.value) return
    storeSnapshot(); invalidateEditing()
    status.value='demo'; selection.value=demoSelection(); lockedCategories.value=new Set()
    view.value='assembled';activeCategory.value='TRUCK';demand.value=defaultDemand();message.value='已还原示范板。'
  }
  function startDemo() {
    if (saving.value || status.value==='editing') return
    storeSnapshot();invalidateEditing();beginEditing()
    message.value='已开始搭配'
  }
  function startBlank() {
    if (saving.value) return
    storeSnapshot();invalidateEditing();status.value='editing';selection.value={};lockedCategories.value=new Set()
    view.value='assembled';activeCategory.value='DECK';message.value='已清空配件，可以从任意部件开始。'
  }

  function currentBody() { return {demand:demandBody(demand.value),selection:packageSelection(selection.value)} }
  function clearCalc() { ++calcEpoch; clearTimeout(task);evaluationLoading.value=false;evaluation.value=null }
  async function retryEvaluation({showError=true}={}) {
    clearCalc()
    if (status.value!=='editing' || !Object.keys(selection.value).length) return null
    const id=calcEpoch, body=currentBody();evaluationLoading.value=true
    try {
      const result=await boardApi.evaluate(body)
      if (!alive || id!==calcEpoch) return null
      if (!result?.calculationVersion || result.requiresConfirmation) throw new Error()
      evaluation.value=result; actionError.value='';return result
    } catch (error) {
      if (alive&&id===calcEpoch&&showError) actionError.value=error?.status===400 || error?.status===404
        ? '有配件暂不可用，请换一件再试。' : '暂时无法检查适配。'
      return null
    } finally { if (id===calcEpoch) evaluationLoading.value=false }
  }
  watch([selection,status,()=>demand.value.purpose,()=>demand.value.surface,()=>demand.value.budgetCents,()=>demand.value.preference],()=>{
    clearCalc()
    if (status.value==='editing'&&Object.keys(selection.value).length) task=setTimeout(()=>retryEvaluation(),240)
  },{flush:'sync'})
  async function resolveParts(keys,{allowExamples=false}={}) {
    const pairs=await Promise.all(categories.flatMap(category=>{
      const key=keys[category]
      if (!variantKeyValid(key)) return []
      return [boardApi.variant(key).then(data=> variantItem(data,category)).catch(()=>null)
        .then(found=>[category,found?.key===key ? found : allowExamples ? fallback(category,key) : null])]
    }))
    return {parts:Object.fromEntries(pairs.filter(([,p])=>p)),missing:pairs.filter(([,p])=>!p).map(([c])=>({category:c,label:studioLabels[c]}))}
  }
  async function populateExampleData() {
    const starting=selection.value, owner=getToken()
    const pairs=Object.fromEntries(categories.flatMap(c=>isOfficialReference(starting[c])?[[c,starting[c].key]]:[]))
    if(!Object.keys(pairs).length)return
    const real=await resolveParts(pairs)
    if(!alive||status.value!=='editing'||owner!==getToken()||saving.value)return
    const keep={...selection.value};let changed=false
    for(const [kind,part] of Object.entries(real.parts)) if (keep[kind]===starting[kind]&&isOfficialReference(keep[kind])){
      keep[kind]=part;changed=true
    }
    if(changed)selection.value=keep
  }
  function beginBrowse() {
    beginBrowseDraft({ selection:{...selection.value},locked:new Set(lockedCategories.value),status:status.value,name:buildName.value,
      demand:{...demand.value},view:view.value,active:activeCategory.value })
  }
  function normalizeDemand(input) {
    const p=input?.purpose, s=input?.surface ?? input?.studioSurface, pref=input?.preference
    return {
      purpose:purposes.includes(p)?p:'BALANCED',
      surface:surfaces.includes(s)?s:'MIXED',
      budgetCents:checkedBudget(input?.budgetCents),
      preference:preferences.includes(pref)?pref:null
    }
  }
  function recipeKeys(parts=selection.value) {
    return Object.fromEntries(packageSelection(parts).items.map(x=>[x.category,x.variantKey]))
  }
  async function requestGuide(input) {
    if(saving.value || opening.value) return null
    const candidate=normalizeDemand(input)
    if(input?.budgetCents!=null && candidate.budgetCents===null){guidedError.value='预算必须是正数。';return null}
    demand.value=candidate; actionError.value=''; message.value=''
    const current=++guideEpoch;guidedLoading.value=true;guidedState.value='';guidedResults.value=[];guidedMeta.value=null;guidedError.value=''
    const lockedSelection=Object.fromEntries([...lockedCategories.value].flatMap(c=>
      variantKeyValid(selection.value[c]?.key) ? [[c,selection.value[c].key]] : []))
    try {
      const result=await studioApi.recommend({purpose:candidate.purpose,surface:candidate.surface,budgetCents:candidate.budgetCents,lockedSelection})
      if (!alive||current!==guideEpoch)return null
      if (!Array.isArray(result?.alternatives)) throw new Error()
      guidedState.value=result.state;guidedResults.value=result.alternatives.filter(a=>validBuild(a.selection))
      guidedMeta.value={
        searchTruncated:Boolean(result.searchTruncated),
        evaluatedCount:Number.isSafeInteger(result.evaluatedCount)?result.evaluatedCount:null,
        evaluationLimit:Number.isSafeInteger(result.evaluationLimit)?result.evaluationLimit:null,
        minimumFeasiblePlan:result.minimumFeasiblePlan || null,
        shortfallCents:Number.isSafeInteger(result.shortfallCents)?result.shortfallCents:null
      }
      if(!guidedResults.value.length) guidedError.value = result.state==='BUDGET_INSUFFICIENT' ? '当前可核价格的方案超出预算。'
        : result.state==='NO_MATCH' ? '没有找到符合条件的搭配。试试调整用途或预算。' : '资料不足，暂时不能给出可靠套装。'
      return result
    } catch (error) {
      if (alive&&current===guideEpoch) guidedError.value=safeText(error?.message,'暂时无法推荐，请重试。')
      return null
    } finally { if (current===guideEpoch) guidedLoading.value=false }
  }
  async function applyGuide(result) {
    if (saving.value||opening.value||!validBuild(result?.selection)) return false
    const keys=result.selection
    if (Object.entries(keys).some(([category,key])=>!categories.includes(category)||!variantKeyValid(key))) return false
    if ([...lockedCategories.value].some(c=>keys[c]!==selection.value[c]?.key)) {
      guidedError.value='这套推荐与当前锁定件不一致，请重新推荐。';return false
    }
    const id=++loadEpoch, original=selection.value; opening.value=true
    try {
      const resolved=await resolveParts(keys)
      if(!alive||id!==loadEpoch||original!==selection.value) return false
      if([...lockedCategories.value].some(c=>keys[c]!==selection.value[c]?.key)){guidedError.value='锁定件已变化，请重新推荐。';return false}
      if(resolved.missing.length) { guidedError.value='部分推荐配件已变化，请重新推荐。'; return false }
      storeSnapshot(); invalidateEditing({clearGuide:false}); selection.value=resolved.parts; status.value='editing'
      activeCategory.value='DECK'; message.value='已试装推荐搭配，原锁定件保留。';return true
    } finally { if (id===loadEpoch) opening.value=false }
  }
  function stashForLogin() {
    try { sessionStorage.setItem(sessionKey,JSON.stringify({at:Date.now(),keys:recipeKeys(), demand:demand.value,
      locks:[...lockedCategories.value]})) } catch {}
  }
  async function save() {
    if(saving.value) return null
    if(status.value!=='editing' || !Object.keys(selection.value).length) {
      actionError.value='先用示范板开始搭配，或从配件库选一件再保存。'; return null
    }
    if(!getToken()) {
      stashForLogin()
      await router.push({path:'/login',query:{returnTo:studioPath}})
      return null
    }
    const name=buildName.value.trim(); if (!name || name.length>80){actionError.value='请填写 1–80 字的方案名称。';return null}
    const prev=evaluation.value?.calculationVersion
    const original=selection.value; const stableInput=JSON.stringify(currentBody()); const owner=getToken()
    const fingerprint=JSON.stringify([name,stableInput])
    if(savedPlan.value&&savedFingerprint===fingerprint) {message.value='这份搭配已经保存在「我的方案」。';return savedPlan.value}
    saving.value=true; actionError.value='';message.value=''
    try{
      const current=await retryEvaluation()
      if(!alive||!current||original!==selection.value||stableInput!==JSON.stringify(currentBody())||owner!==getToken())return null
      if (current.validationState==='INCOMPATIBLE') { actionError.value='请先更换不兼容的配件。';return null }
      if(prev && current.calculationVersion!==prev && confirmSaveVersion!==current.calculationVersion) {
        confirmSaveVersion=current.calculationVersion;actionError.value='规格或估价有变更，核对最新结果后再点一次保存。';return null
      }
      const result=await boardApi.save({...currentBody(),name,expectedCalculationVersion:current.calculationVersion})
      if(!alive||owner!==getToken())return null
      if(!variantKeyValid(result?.key))throw new Error()
      savedFingerprint=fingerprint;savedPlan.value=result;message.value='已保存到「我的方案」。';return result
    }catch(e){
      if(!alive||owner!==getToken())return null
      if(e?.errorCode==='CATALOG_CHANGED'||e?.errorCode==='PRICE_CHANGED'){
        await retryEvaluation({showError:false});actionError.value='目录或价格刚更新，请核对后再保存。'
      }else actionError.value=safeText(e?.message,'未能确认保存结果，请查看「我的方案」。')
      return null
    }finally{saving.value=false}
  }
  function share() {
    if(!Object.keys(selection.value).length){actionError.value='先添加配件再分享。';return ''}
    if(typeof window==='undefined') return recipePath(selection.value)
    return new URL(recipePath(selection.value), window.location.origin).href
  }
  async function openInAssistant() {
    if(saving.value || !Object.keys(selection.value).length) {
      actionError.value='先添加配件再前往选板助手。'; return false
    }
    try {
      storeContinuation({
        demand: demandBody(demand.value),
        selection: packageSelection(selection.value),
        name: buildName.value.trim() || '我的街式搭配',
        note: ''
      })
    } catch {
      actionError.value='无法暂存当前搭配，请允许浏览器会话存储后重试。'; return false
    }
    await router.push('/board-assistant')
    return true
  }
  function authChanged(){
    const current=getToken()
    if(lastIdentity && lastIdentity!==current){
      ++loadEpoch;clearCalc();history.value=[];selection.value=demoSelection();lockedCategories.value=new Set()
      status.value='demo';buildName.value='我的街式搭配';demand.value=defaultDemand();invalidateEditing()
      opening.value=false;message.value='登录状态已变更，已清除当前搭配。'
    }
    lastIdentity=current
  }
  async function loadRoute(){
    const id=++loadEpoch
    let keys=readBuild(route.query), title='', restored=null, locks=[]
    const queryDemand = readDemandQuery(route.query)
    if (queryDemand) restored = { ...defaultDemand(), ...queryDemand }
    const plan=variantKeyValid(route.query.plan)?route.query.plan:null
    if(!plan&&!Object.keys(keys).length){
      const restoredBrowse=takeBrowseDraft()
      if(restoredBrowse){
        selection.value=restoredBrowse.selection;lockedCategories.value=restoredBrowse.locked
        status.value=restoredBrowse.status;buildName.value=restoredBrowse.name;demand.value=restoredBrowse.demand
        view.value=restoredBrowse.view;activeCategory.value=restoredBrowse.active
        if(restoredBrowse.picked){
          const part=restoredBrowse.picked
          setPart(part.category,part)
        }
        return
      }
    }
    if(!plan && !Object.keys(keys).length && getToken()) {
      try{
        const raw=sessionStorage.getItem(sessionKey)
        if(raw){sessionStorage.removeItem(sessionKey);const draft=JSON.parse(raw)
          if(Date.now()-draft.at <= maximumAge && Date.now()>=draft.at && validBuild(draft.keys)){
            keys=draft.keys;restored=normalizeDemand(draft.demand);locks=Array.isArray(draft.locks)?draft.locks:[]
          }}
      }catch{}
    }
    if(!plan&&!Object.keys(keys).length) return
    opening.value=true
    try{
      let snapshotItems=new Map()
      if (plan) {
        if(!getToken()){actionError.value='这是个人方案，请在自己的账号登录后从「我的方案」打开。';return}
        const {snapshot}=await boardApi.plan(plan)
        if(snapshot?.selection?.kind!=='ASSEMBLY')throw new Error('只有组装方案可以在装板工作室编辑。')
        keys=Object.fromEntries(snapshot.selection.items.map(x=>[x.category,x.variantKey]))
        snapshotItems=new Map((snapshot.items || []).map(item=>[item.category,item]))
        title=snapshot.name;restored=normalizeDemand(snapshot.demand)
      }
      const resolved=await resolveParts(keys,{allowExamples:!plan})
      if(!alive||id!==loadEpoch)return
      history.value=[];status.value='editing';selection.value=resolved.parts
      lockedCategories.value=new Set(locks.filter(c=>categories.includes(c)&&resolved.parts[c]))
      if(title) buildName.value=title
      if(restored) demand.value=restored
      message.value=plan?'方案已载入。':'搭配已载入。'
      if(resolved.missing.length){
        const details=resolved.missing.map(({category,label})=>{
          const old=snapshotItems.get(category)
          return old ? `${label}（原选：${itemName(old)}，已下架或不可用）` : label
        })
        message.value=`未载入：${details.join('、')}，其余原选配件已保留且未自动替换。`
      }
    }catch(e){if(alive&&id===loadEpoch)actionError.value=safeText(e?.message,'无法载入该搭配。')}
    finally{if(id===loadEpoch)opening.value=false}
  }
  onMounted(()=>{window.addEventListener(getAuthChangedEventName(),authChanged);window.addEventListener('storage',authChanged);void loadRoute()})
  watch(()=>route.fullPath,()=>void loadRoute())
  onBeforeUnmount(()=>{alive=false;clearCalc();++guideEpoch;++loadEpoch;window.removeEventListener(getAuthChangedEventName(),authChanged);window.removeEventListener('storage',authChanged)})
  return {selection,view,activeCategory,lockedCategories,canUndo,buildName,status,message,actionError,evaluation,evaluationLoading,
    guidedState,guidedResults,guidedMeta,guidedLoading,guidedError,opening,saving,savedPlan,demand,demoCandidates,
    setPart,removePart,setView,setActiveCategory,toggleLock,undo,reset,startDemo,startBlank,beginBrowse,save,share,openInAssistant,retryEvaluation,
    requestGuide,recommend:requestGuide,applyGuide,applyRecommendation:applyGuide}
}
