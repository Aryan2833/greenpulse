# GreenPulse Ahmedabad

A clean air map for NGOs in Ahmedabad. It helps a small team find likely pollution sources, visit them, report them and follow up.

Open it: https://aryan2833.github.io/apps/greenpulse/

- **Pollution.** Places where ground was cleared in the past year, with before and after satellite photos, plus 31 industrial areas and the city dump. Sort them by distance from you. Each shows the schools and hospitals within 500 metres.
- **Report what you see.** Mark waste burning, smoke or dust from where you are standing. Tick what you saw and the complaint is written for you, in English or Gujarati, with the ward number, name and mobile number the city asks for. Send it by email, or use the phone, WhatsApp and web steps shown.
- **Trees.** Open plots and wards ranked by how much they need shade. This is for heat. Trees do little for dirty air.
- **My cases.** Status, complaint number, follow-up reminders and a ready follow-up letter, kept in your own browser. Send a case to a teammate as a link, plan a visit route, or move everything with a backup file.
- **Photos.** Add up to six to a case. They are shrunk, stamped with the ward, map position and date, and sent with the complaint from your phone. They stay in your browser and are not part of links or backups.
- **After you report.** Add a date each time it happens again. When the office says it is done, go and check, and either mark it fixed or send the follow-up that says it was closed without being fixed. After 30 days it writes a Right to Information request. My cases also gives a summary of results to show a ward office or the press.
- **No signal.** After the first visit the map opens offline.
- **Guide.** What causes the pollution, when the air is worst, and what the map cannot tell you.

## Where it fits

It does not register complaints. The city's own [complaint service](https://www.amccrs.com) and the national [Sameer app](https://play.google.com/store/apps/details?id=com.cpcb) do that. GreenPulse comes before and after: finding places to check, writing a complete complaint, and keeping a group's own record of what was really fixed. It has no public reports map, because most of those [stay empty](https://ictworks.org/crowdglobe-dead-ushahidi-reality-behind-12795-crowdmaps).

## Run it

It is a plain web page with no build step and no keys. Serve the folder with any web server:

    python3 -m http.server 8000

Then open http://localhost:8000. It works as it is on GitHub Pages.

## Languages

The Gujarati text is in `data/gu.js`, keyed by the English phrase. It has not been checked by a native speaker yet, so corrections are welcome. The Trees and Guide pages are in English only.

## Refresh the data

    pip install -r pipeline/requirements.txt
    python pipeline/1_fetch.py      # satellite, heat, air and monitor data
    python pipeline/2_places.py     # buildings, roads, schools and place names
    python pipeline/3_score.py      # finds open ground and scores the need
    python pipeline/4_export.py     # writes data/data.js and the map pictures
    python pipeline/5_sources.py    # writes data/sources.js

For a new year, change the satellite dates at the top of `1_fetch.py`, the map release in `2_places.py`, and the photo dates in `app.js`. Run them in order.

## Data credits

Contains modified Copernicus Sentinel data 2024 to 2026. USGS Landsat 8. ESA WorldCover 2021 (CC BY 4.0). Overture Maps and OpenStreetMap contributors (ODbL). Ward map by [DataMeet](https://github.com/datameet/Municipal_Spatial_Data) (CC BY 4.0). OpenAQ and CPCB monitors. Live air from [Open-Meteo](https://open-meteo.com) (CC BY 4.0, free for non-commercial use). Emission shares from [UrbanEmissions](https://urbanemissions.info/india-apna/ahmedabad-india/). Map drawn with Leaflet (BSD 2-Clause). Anek Latin and Anek Gujarati by Ek Type (OFL).

## Licence

The code is under the MIT licence. The data and the vendored files keep their own licences, listed above.
