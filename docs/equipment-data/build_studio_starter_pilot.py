"""Rebuild the dated, review-only Board Studio patch from the untouched reference v2.
No network, images, live retailer prices, stock refresh or production writes.
"""
import copy
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).parent
BASE = HERE / "normalized-equipment.reference.v2.json"
DEST = HERE / "studio-starter-pilot-20261217.json"
CHECKED = "2026-12-17T05:47:50Z"
# Editorial recheck window, not a vendor stock/price TTL.
RECHECK = "2026-12-31T05:47:50Z"
SPITFIRE = "https://www.spitfirewheels.com/formulafour/"
INDEPENDENT = "https://independenttrucks.com/trucks"
BONES = "https://bonesbearings.com/bonesr-redsr-skateboard-bearings-8-pack"
SANTA = ("https://nhsskatedirect.com/products/"
         "8-00in-x-31-62in-classic-dot-santa-cruz-skateboard-deck-11117701")
DBH = "https://www.dobyheart.com/product.html"


def source(url, title, anchor, note):
    return dict(url=url, title=title, collectedAt=CHECKED, collectedDate=CHECKED[:10],
                verificationStatus="VERIFIED", evidenceRef=f"STUDIO_STARTER_PILOT.md#{anchor}", note=note)


def indexed(data, group):
    return {row["key"]: row for row in data[group]}


def change(row):
    row = copy.deepcopy(row)
    row["version"] = row.get("version", 1) + 1
    return row


def sourced_field(field, value, evidence, key):
    return dict(field=field, value=value, checkedAt=CHECKED, appliesTo=dict(variantKey=key),
                verificationStatus="VERIFIED", factNature="MANUFACTURER_SPEC", url=evidence["url"],
                evidenceRef=evidence["evidenceRef"])


def build():
    base = json.loads(BASE.read_text(encoding="utf-8"))
    products = indexed(base, "products")
    variants = indexed(base, "variants")
    quotes = indexed(base, "quotes")
    by_product_mapping = {row["productKey"]: row for row in base["mapping"]}
    patch = dict(schemaVersion=1, datasetVersion="2026-12-17-studio-starter-reviewed-01",
                 products=[], variants=[], quotes=[], rules=[], templates=[], mapping=[], gaps=[])
    spitfire = source(SPITFIRE, "Spitfire Formula Four Classic 尺寸表", "spitfire",
                      "Classic 轮的直径、宽度和滚动面宽。按已存在的 52 / 54 mm 规格订正，不推断库存或扩组合。")
    for key, old in variants.items():
        diameter = old["specs"].get("diameterMm")
        if old["productKey"] != "WHEEL-001" or diameter not in (52, 54):
            continue
        width, contact = {52:(32,15.5),54:(33.5,16.5)}[diameter]
        row = change(old)
        row["specs"].update(widthMm=width, contactPatchMm=contact)
        row["sources"].append(spitfire)
        row["fieldEvidence"] = [*row.get("fieldEvidence", []),
                                sourced_field("widthMm", width, spitfire, key),
                                sourced_field("contactPatchMm", contact, spitfire, key)]
        patch["variants"].append(row)

    independent = source(INDEPENDENT, "Independent 官方桥型与尺寸表", "independent",
                         "144 白名单同一轴宽；Forged Hollow 的 53.5 mm 与 Mid Standard 的 52 mm 来自各自型号段落。")
    for suffix, model, height, description in [
        ("FORGED-HOLLOW", "Stage 11 Forged Hollow", 53.5,
         "锻造底座、中空轴与主桥钉。与 Stage 11 Standard 144 的 55 mm 桥高区分。"),
        ("MID-STANDARD", "MiD Standard Inverted Kingpin", 52,
         "倒置主桥钉；常规高度为 52 mm，与 Stage 11 Standard 的 55 mm 区分。"),
    ]:
        key = f"INDEPENDENT-{suffix}"
        variant = f"{key}--144"
        product = dict(key=key, version=1, legacyEquipmentId=None, sourceRecordId=f"studio-20261217-{key}",
                       category="TRUCK", brand="Independent", model=model, active=True,
                       description=description, suitabilityTags=[], levelTags=[], sources=[independent],
                       imageSource=None, imageLicenseStatus="UNAUTHORIZED", pricingMode="REFERENCE")
        shape = dict(key=variant, productKey=key, label=f"144 · {model}", active=True, version=1,
                     pricingMode="REFERENCE", specs=dict(sizeCode="144", construction=model, axleWidthInch=8.25,
                     heightMm=height, deckMinInch=None, deckMaxInch=None), rawSpec={},
                     verificationStatus="RECORDED", sources=[independent],
                     fieldEvidence=[sourced_field("heightMm",height,independent,variant),
                                    sourced_field("axleWidthInch",8.25,independent,variant)],
                     compatibilityAdvice=dict(suggestedDeckMinInch=8.2,suggestedDeckMaxInch=8.375,
                                              factNature="MANUFACTURER_ADVICE",hardBoundary=False))
        patch["products"].append(product)
        patch["variants"].append(shape)
        patch["mapping"].append(dict(
            sourceRecordId=product["sourceRecordId"], productKey=key, variantKeys=[variant],
            quoteKeys=[], ruleKeys=[], basis="Independent official geometry checked; no executable compatibility threshold inferred.",
            sourcePath=independent["evidenceRef"],
            sourceRecordSha256=hashlib.sha256(json.dumps(shape, sort_keys=True, ensure_ascii=False).encode()).hexdigest()))

    for row_key, url, title, anchor, description, external_sku, model, scope in [
        ("BRG-001--overseas-price", BONES, "Bones Bearings 官方商品页", "bones",
         "官方页面标题确认为 Bones REDS 8 粒装；SKU BSACBR88。海外报价不启用为国内估价。",
         "BSACBR88", "REDS 8 pack", "VARIANT_PAGE"),
        ("DECK-002--overseas-price", SANTA, "NHS Skate Direct 官方商品页", "nhs",
         "官方页明确 8.00 × 31.62 英寸；未核对可独立读取的商家规格编号，按商品页处理。",
         None, "Classic Dot 8.00 × 31.62 in", "PRODUCT_PAGE"),
    ]:
        row = change(quotes[row_key])
        evidence = source(url, title, anchor, description)
        row["sources"].append(evidence)
        row["purchaseChannel"] = dict(url=url,targetType=scope,displayName=title,market="OVERSEAS",
            variantLabel=model,availability="UNKNOWN",checkedAt=CHECKED,expiresAt=RECHECK,
            evidenceRef=evidence["evidenceRef"],published=True)
        if external_sku:
            row["purchaseChannel"]["externalSku"] = external_sku
        assert not row["active"] and row["currency"]=="USD"
        patch["quotes"].append(row)

    product = change(products["WHEEL-009"])
    product["sources"].append(source(DBH,"DBH 官方产品目录","dbh",
        "列出 52 mm / 100A 技巧轮。产品列表非具体购买页，没有核对包装、库存或可下单详情。"))
    patch["products"].append(product)

    for key in ["WHEEL-001","WHEEL-009","BRG-001","DECK-002"]:
        original=copy.deepcopy(by_product_mapping[key])
        original["variantKeys"]=[row["key"] for row in patch["variants"] if row["productKey"]==key]
        original["quoteKeys"]=[row["key"] for row in patch["quotes"] if row["sourceProductKey"]==key]
        original["ruleKeys"]=[]
        patch["mapping"].append(original)
    return patch


if __name__ == "__main__":
    data=build()
    DEST.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("Base SHA256:",hashlib.sha256(BASE.read_bytes()).hexdigest())
    print("Pilot rows:",{group:len(data[group]) for group in ("products","variants","quotes","rules")})
    print("Pilot SHA256:",hashlib.sha256(DEST.read_bytes()).hexdigest())
