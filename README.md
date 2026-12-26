# GreenPulse Ahmedabad

A clean air map for NGOs in Ahmedabad. It helps a small team find likely pollution sources, visit them, report them and follow up.

Open it: https://aryan2833.github.io/apps/greenpulse/

- **Pollution.** Places where ground was cleared in the past year, with before and after satellite photos, plus 31 industrial areas and the city dump. Each shows the schools and hospitals within 500 metres. Tick what you saw on a visit and the complaint is written for you.
- **Trees.** Open plots and wards ranked by how much they need shade. This is for heat. Trees do little for dirty air.
- **My cases.** Status, complaint number and follow-up reminders, kept in your own browser.
- **Guide.** What causes the pollution, when the air is worst, and what the map cannot tell you.

## Run it

It is a plain web page with no build step and no keys. Serve the folder with any web server:

    python3 -m http.server 8000

Then open http://localhost:8000. It works as it is on GitHub Pages.

## Refresh the data

    pip install -r pipeline/requirements.txt
    python pipeline/1_fetch.py      # satellite, heat, air and monitor data
    python pipeline/2_places.py     # buildings, roads, schools and place names
    python pipeline/3_score.py      # finds open ground and scores the need
    python pipeline/4_export.py     # writes data/data.js and the map pictures
    python pipeline/5_sources.py    # writes data/sources.js

For a new year, change the satellite dates at the top of `1_fetch.py`, the map release in `2_places.py`, and the photo dates in `app.js`. Run them in order.

## Data credits

Contains modified Copernicus Sentinel data 2024 to 2026. USGS Landsat 8. ESA WorldCover 2021 (CC BY 4.0). Overture Maps and OpenStreetMap contributors (ODbL). Ward map by [DataMeet](https://github.com/datameet/Municipal_Spatial_Data) (CC BY 4.0). OpenAQ and CPCB monitors. Live air from [Open-Meteo](https://open-meteo.com) (CC BY 4.0, free for non-commercial use). Emission shares from [UrbanEmissions](https://urbanemissions.info/india-apna/ahmedabad-india/). Map drawn with Leaflet (BSD 2-Clause). Anek Latin by Ek Type (OFL).

## Licence

The code is under the MIT licence. The data and the vendored files keep their own licences, listed above.
