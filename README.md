# NEXRAD Level III Viewer

A browser-based NEXRAD Level III archive viewer for historical radar analysis. Files are processed locally in the browser; the viewer does not upload radar data to a server.

## Features

- Load individual Level III messages and ZIP, TAR, TAR.GZ, TGZ, and UNIX-compress `.Z` / `.tar.Z` archives.
- Extract station, product, timestamp, elevation, VCP, and radar-site coordinates from message headers.
- Decode the Level III message header, product description, symbology layers, radial packet code 16, and 16-level RLE radial packet AF1F.
- Plot radial products on an interactive Leaflet map with a MapTiler dark basemap, radar-site marker, and range rings.\n- Render the main geographic radar layer directly from radial bins using WebGL polar textures with nearest-neighbor sampling. The map does not fall back to PNG rendering; WebGL errors are shown in the interface.
- Animate scans through a product/elevation-filtered timeline.
- Import GeoJSON warning polygons, SPC outlooks, boundaries, and other user-supplied map overlays.
- Compare four products or scans side-by-side; the panels follow the selected timeline time while retaining their individual product selections.
- Export the current PPI as PNG and the complete decoded radial bins plus metadata as JSON.
- Inspect tabular text blocks and parser warnings for non-radial products.

## Radial products currently decoded

| Product code | Common product | Current display |
|---:|---|---|
| 19–21 | N0R/N1R/N2R/N3R legacy base reflectivity | 16-level reflectivity categories and PPI |
| 25, 27 | N0W and N0V/N1V/N2V/N3V legacy base velocity | 16-level velocity categories and PPI |
| 28, 30 | NSP/NSW spectrum width | 8-level category PPI |
| 56 | N0S/N1S/N2S/N3S storm-relative velocity | 16-level velocity categories and PPI |
| 78–80 | N1P/N3P/NTP rainfall accumulation | 16-level category PPI plus tabular product parameters |
| 94, 153 | Digital base reflectivity | Scaled dBZ radial PPI |
| 99, 154 | Digital base velocity | Scaled m/s radial PPI |
| 165 | Hydrometeor classification | Hydrometeor class PPI |

The decoder also reads tabular text blocks when present, including the N1P, NTP, NHI, NST, and NTV products in the KNKX archive. Non-radial products remain available in the catalog and their tabular text can be inspected even when the graphical overlay is not yet rendered.

### Important format limitations

Level III is a family of many product formats, not one uniform image format. This version does **not** yet render every possible NEXRAD Level III product. In particular, vector/symbol overlays, many raster products (including composite reflectivity and layer products), VAD graphics, and some newer dual-polarization products are not fully decoded. The 8-level NSP/NSW spectrum-width radial products are decoded. Unsupported packet types are reported as warnings rather than drawn as invented data.

For image-style legacy products, the 16-level color categories are shown using example ROC product-specification palettes. The reflectivity dBZ ranges and velocity thresholds can vary with operational mode and site adaptation, so category colors/labels are not a substitute for the original site-specific product legend. Digital reflectivity and digital velocity products use their encoded data scales.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm run dev
```

Open the local URL printed by Vite.

To make a production build:

```bash
npm run build
npm run preview
```

## GitHub Pages

The repository includes a GitHub Actions workflow at `.github/workflows/deploy.yml`. In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**. Pushes to `main` will build and deploy the app.

The Vite base path is configured for this repository name: `/nexrad-level3-viewer/`.\n\nAdd a repository Actions secret named `VITE_MAPTILER_KEY` with your MapTiler public API key: **Settings → Secrets and variables → Actions → New repository secret**. Restrict the key in MapTiler to your GitHub Pages domain. The key is injected at build time and is not committed to the repository. For local development, copy `.env.example` to `.env.local` and set `VITE_MAPTILER_KEY=your_key`.

## Using the KNKX 19 February 2005 archive

1. Open the viewer.
2. Choose the supplied ZIP archive or the daily `.tar.Z` archive and drop it onto the upload area. ZIP/TAR extraction filters out non-Level-III status text messages.
3. Wait for the file catalog to populate.
4. Choose the product code, for example `N0R`, `N0V`, or `N0S`.
5. Choose an elevation if multiple tilts are present.
6. Use the scan timeline and Play button to animate the selected product.
7. Switch to Four-panel comparison to compare up to four loaded scans/products.

The supplied `KNKX_20050219_1600-1900UTC_LevelIII.zip` contains 1,503 archive members: 1,479 `SDUS` Level III product messages, 23 `GSM` status messages, and a README. The status messages are filtered out during archive extraction. The Level III product files cover 16:02–18:59 UTC and include 37 product abbreviations. Most products have 42 scans; the RCM and N3P groups have fewer. The requested 08:00–11:00 PST interval corresponds to 16:00–19:00 UTC on 19 February 2005.

## Technical notes

- Level III message fields are read big-endian.
- Message offsets are resolved from the product-description block's halfword offsets.
- Packet 16 radials preserve missing/range-folded bins and scale digital reflectivity/velocity values.
- Packet AF1F run-length encodes 16-level radial image values; NSP/NSW use 8-level categories within the packet encoding. Its packet scale factor is a display-pixel scale, not a physical range; legacy product range resolution is selected by product code.
- BZip2-compressed product payloads are decompressed before symbology parsing.
- UNIX `.Z` archives are decompressed in-browser before TAR extraction.
- Large daily archives can use substantial memory because extracted messages remain available for timeline playback. Clear the file catalog when finished.

## References

- [NWS Radar Operations Center: Level III data types and archive information](https://www.roc.noaa.gov/level-three-data-types.php)
- [NWS Radar Operations Center: Interface Control Documents](https://www.roc.noaa.gov/interface-control-documents.php)
- [2620001 ICD for RPG to Class 1 User, Build 23.0](https://www.roc.noaa.gov/public-documents/icds/2620001AC.pdf)
- [2620003 ICD for Product Specification, Build 18.0](https://www.roc.noaa.gov/public-documents/icds/2620003X.pdf)
- [NOAA NCEI NEXRAD Level III product descriptions](https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar)
- [nexrad-level-3-data parser reference](https://github.com/netbymatt/nexrad-level-3-data)

## License

MIT. The project uses open-source dependencies; see their respective licenses.
