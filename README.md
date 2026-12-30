# Thermodyne Plate Inventory Register

A local-first web application: plate registration, 3D view, nesting, cutting, leftover (remnant) tracking, traceability and reports.

## Run it

**Easiest:** open `Plate_Inventory_and_Cutting.html` in Chrome or Edge. Nothing to install, works offline.

**Modular version (this folder):**
- Windows: double-click `start-windows.bat` (needs Node.js or Python).
- Any system: `node server.js`, then open http://localhost:8080
- Or upload this folder to any static web host. No build step.

Use ONE way of opening it, always in the same browser. The single file, localhost and a hosted address each keep their OWN separate records. Move records between them with Reports > Backup and restore.

## Daily use
1. **Plate Registration** - enter heat, plate no., grade and size. Exact duplicates are refused.
2. **Cutting Management > New cutting job** - pick a plate or leftover, add components, nesting runs automatically. Move parts in "2D layout" if needed.
3. **Save as theoretical plan** reserves the material. **Confirm actual cutting** only after the plate is really cut.
4. The leftover gets a Remnant ID with its real shape. Use it for the next job from **Leftover Inventory**.
5. **3D Cutting View** - follow the chain plate > job > leftover > job, and play the cutting simulation.
6. **Reports > Download backup** regularly.

## How the numbers are made
- All dimensions in mm; polygon arithmetic on a 0.001 mm integer grid (Clipper).
- `remaining = material - (each part grown by the kerf)`, calculated as polygons. Square corners stay square.
- Neighbouring parts are one kerf apart (shared cut line) unless "Extra gap between parts" is set.
- Strips narrower than the minimum reusable width become scrap trim. A connected leftover is never broken apart by this.
- Pieces that are physically separate after the cut get separate Remnant IDs.
- Every cut must balance: before = used + leftover + trim + kerf.
- Weight = area x thickness x density of the grade (use Other grade in registration to add one). It is theoretical, not a weighbridge value.
- Yield / utilisation = used / (used + trim + kerf + scrapped). Leftover in stock is not waste.
- Discs are cut as 180-sided outlines (area 0.02 % under a true circle). Discs and custom outlines are nested by their bounding rectangle; parts can be moved closer by hand in the 2D layout.

## Limits
- Data stays in this browser on this device (IndexedDB). It is not a shared multi-user database.
- The original plate drawing (screen, PDF, full-size DXF) is generated from the registered size, not uploaded.
- Attached PDF / DWG / DXF files are stored as references. Their geometry is NOT read.
- The cutting simulation is for viewing. The application does not produce CNC programs.
- There are no user logins. Anyone who can open the browser profile can change records.

## Code map
| Folder | Purpose |
|---|---|
| `js/geometry/` | polygon engine, cut calculation, nesting, Web Worker |
| `js/core/` | storage adapter, state, atomic commits |
| `js/services/` | plate / cutting / leftover rules, totals, backup |
| `js/three/` | Three.js viewer, simulation, toolbar |
| `js/views/` | one file per screen |
| `js/reports/` | eight reports, Excel / PDF / CSV |
| `tests/` | geometry tests: `node --test` |

**Cloud database later:** write a class with the same four methods as `IndexedDbAdapter` in `js/core/db.js` (`open`, `loadAll`, `commit`, `getFile`) and use it in `js/core/store.js`. For several users at once, also generate record numbers and check stock status on the server.

Third-party (bundled in `vendor/`): Three.js (MIT), Clipper (Boost), jsPDF and AutoTable (MIT), ExcelJS (MIT). Font: IBM Plex Sans (OFL).
