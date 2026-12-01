# Research: cattle herds, virtual fencing and grazing Phragmites

Date: 2026-11-30.

An AI research agent gathered this on the web. The key numbers used on the home page were then re-checked against the source pages; those are marked ✔. Have a real expert check anything before relying on it in a presentation (USU Extension is the obvious one: see "Who to contact").

## Short version

- **Grazing reduces Phragmites but does not kill it.** ✔ USU and Utah DWR found that grazing at 1.2 AUM per acre for two summers cut Phragmites biomass by 67% compared with ungrazed areas, with little effect on water quality. The fact sheet says "grazing alone does not kill Phragmites". Fall herbicide is the most effective single method, and grazing works best as one step in a herbicide sequence. ([USU fact sheet, 2019](https://extension.usu.edu/wetlands/research/cattle-grazing-for-invasive-phragmites-australis-management-in-northern-utah-wetlands))
- **Native plants may not return on their own.** After 2–3 years of grazing and herbicide, managers should consider seeding natives. ✔ (same fact sheet) A 2024 peer-reviewed study also found native recovery was limited (Rohal et al. 2024, *Journal of Environmental Management* 362:121168; the agent read only the abstract).
- **The closest real match to our idea:** USU Extension is testing virtual fences to graze Phragmites in wetlands on public land. ✔ It reports that young Phragmites has about 16–20% crude protein, close to moderate-quality alfalfa hay, falling to about 8–14% later in the season. ([USU Extension, Virtual Fence and Grazing resources](https://extension.usu.edu/boxelder/virtualfence))
- **There is no public herd database**, and herd locations are private ranch data. Collar companies don't offer public data connections. Showing live herds on our map isn't realistic. Public grazing-land maps exist but hardly overlap the Great Salt Lake wetlands (see section 1).

## 1. Herd and grazing data

| Source | What it has | Format | Notes |
|---|---|---|---|
| [BLM National Grazing Allotments](https://gis.blm.gov/arcgis/rest/services/range/BLM_Natl_Grazing_Allotment/MapServer/12) | Allotment outlines, names, numbers and acres. No rancher names. About 1,414 in Utah. | ArcGIS REST (JSON, GeoJSON), 2,000 per request | Federal data, probably public domain (licence text not found). Only 6 allotments fall near the east-shore Great Salt Lake wetlands, all on the Stansbury/Oquirrh side. Most Phragmites wetlands are state waterfowl management areas or a federal refuge. |
| [Utah Trust Lands copy of the BLM layer](https://gis.trustlands.utah.gov/mapping/rest/services/Grazing_Allotment_BLM/FeatureServer/1) | Same as above (1,405 features) | ArcGIS REST | Backup source. |
| [US Forest Service range allotments](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RangeManagement_01/MapServer/0) | Allotments with livestock type and status | ArcGIS REST, 500 per request; also on [Ag Data Commons](https://agdatacommons.nal.usda.gov/articles/dataset/Range_Allotment_Feature_Layer_/25973098) | Mostly mountain forest, far from the lake. |
| [UGRC grazing allotments](https://gis.utah.gov/products/sgid/farming/grazing-allotments/) | Statewide allotments | ArcGIS | Last updated 2009. Avoid. |
| [USDA NASS Quick Stats](https://quickstats.nass.usda.gov/api) | Cattle per county, yearly | JSON/CSV, free key needed | No privacy issue. Needs the notice "This product uses the NASS API but is not endorsed or certified by NASS." Utah had about 760,000 cattle on 1 January 2026 ([NASS Utah overview](https://www.nass.usda.gov/Quick_Stats/Ag_Overview/stateOverview.php?state=Utah)). |
| Utah DWR grazing on waterfowl management areas | — | — | DWR does graze Phragmites there, but no public dataset of the leases was found. Ask DWR. |

## 2. Virtual fencing

**Cost** ✔ (ranges only), from [Virtual Fence Vendors for Cattle: Basic Comparison, University of Arizona, June 2026](https://rangelandsgateway.org/sites/default/files/2026-06/VF-Comparison-06-2026.pdf). Prices are "according to vendor" and vary with herd size:
- Collars: roughly **$250–350 each** up front, often including the first year's subscription.
- A yearly fee per collar after that, plus batteries for some systems.
- Some systems need a **base station costing $5,000–12,500**.
- Systems from different companies don't work together.

The agent's mapping of each price to a company (eShepherd/Gallagher, Halter, Monil, Nofence, Vence) could not be confirmed, because the PDF's company names are logos. Check the PDF before quoting a company's price.

**How the collars work:** the collar plays a sound as the animal nears the virtual line; if it keeps going, it gets a mild electric pulse, and animals learn to turn at the sound. This is how the vendors and the NRCS describe it, but the [NRCS fact sheet](https://www.nrcs.usda.gov/sites/default/files/2024-12/NRCS_Virtual%20Fence%20Systems%20for%20Managing%20Livestock_Factsheet_111224.pdf) timed out when we tried to re-check it.

**Use in the West:**
- The BLM already uses virtual fences in several states ([BLM blog, 2025](https://www.blm.gov/blog/2025-05-07/schrodingers-fence-how-invisible-fences-corral-cows)).
- After the Monroe Canyon Fire (June 2026), the Utah Department of Agriculture and Food's Grazing Improvement Program paid 75% of collar costs ([UDAF press release](https://ag.utah.gov/press-releases/interagency-partnership-facilitates-safe-grazing-after-monroe-canyon-fire-using-virtual-fencing/)).
- No Utah law on virtual fences was found (not ruled out). Fence law is state by state and hasn't caught up ([Ag Proud](https://agproud.com/articles/60667-not-your-grandfathers-fence-legal-considerations-of-the-new-frontier-of-virtual-fencing)).

## 3. Evidence that grazing controls Phragmites

From the [USU fact sheet](https://extension.usu.edu/wetlands/research/cattle-grazing-for-invasive-phragmites-australis-management-in-northern-utah-wetlands) ✔ (Duncan, Hansen, Hambrecht, Cranney, Follstad Shah, Veblen and Kettenring, 2019):
- **Result:** 1.2 AUM per acre over the summer, for two years, cut biomass by 67% compared with ungrazed areas. Water quality effects were negligible.
- **Timing:** draw the water down by about 1 May. Start grazing between 1 May and 1 June, once Phragmites is about 2–3 feet tall. If herbicide follows, take the cattle off by mid-July to early August so the plants regrow enough to take up the spray.
- **Risks:**
  - Manure adds nitrogen and phosphorus, and flooding fresh manure can harm water quality.
  - Keep cattle away from native plants.
  - Keep native cover where cattle reach water, to limit erosion.
  - Cattle can get hoof rot or get stuck in mud.
- **Money:** mowing and trampling after herbicide costs managers about $100 per acre. Grazing can instead earn about $20 per AUM from ranchers.
- **Natives:** dead Phragmites litter can take 2–3 years to break down before native seeds can sprout.

Other studies:
- [Duncan 2019, USU thesis](https://digitalcommons.usu.edu/etd/7420): the research behind the fact sheet.
- [Volesky et al. 2016, Nebraska](https://www.cambridge.org/core/journals/invasive-plant-science-and-management/article/abs/cattle-grazing-effects-on-phragmites-australis-in-nebraska/3EFB7AF5C48C94A6DFDCCAC059930B40):
  - Grazing lowered biomass in years 2–3.
  - Imazapyr herbicide gave full control, but Phragmites came back after 2 years.
  - The reed was not very digestible, so cattle may need extra feed.
- **Gap:** nothing was found on grazing's effect on nesting birds.

## 4. Utah Phragmites context

- Phragmites covers about **26,000 acres** of Great Salt Lake wetlands ([FFSL poster, 2022](https://ffsl.utah.gov/wp-content/uploads/2022-Legislative-GSL-Summit-Poster.pdf)).
- **2022 treatments:** 6,312 acres (4,227 at the Great Salt Lake, 2,086 at Utah Lake). Over 12,000 acres have been treated at the Great Salt Lake since 2016, and cover at Farmington Bay is about 65% lower. The state lists grazing among its methods ([FFSL, 2022](https://ffsl.utah.gov/uncategorized/2022-invasive-phragmites-management-success-on-great-salt-lake-and-utah-lake)).
- A November 2024 state strategy reportedly uses about 30,000 acres and says more than 5,246 have been removed. This was not confirmed because the [PDF](https://ffsl.utah.gov/wp-content/uploads/GSL-Phragmites-Strategy-Overview-and-Reduction-in-water-depletions.pdf) couldn't be read.
- **Treatment map layer:** the [Watershed Restoration Initiative treatment areas](https://dwrmapserv.utah.gov/dwrarcgis/rest/services/WRI/WRI_Treatment_Areas/MapServer) layer timed out when tested, so it is unverified.

## Who to contact (programs, not individuals)

- USU Extension Box Elder County (livestock and grazing; the virtual fence work)
- USU Extension Wetlands / the Kettenring wetland ecology lab
- Utah DWR waterfowl management areas
- Utah Division of Forestry, Fire and State Lands (FFSL) Phragmites program
- Utah Department of Agriculture and Food, Grazing Improvement Program

## What this means for the site

- The home page's "Does grazing work?" section uses only the ✔ facts above.
- Present cows as **one step** (graze, then herbicide, then replant natives), not a cure.
- Don't show live herd positions or rancher data.
- A grazing-allotment map layer would add little, because the allotments barely overlap the wetlands.
