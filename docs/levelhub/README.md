# NumDash Level Hub prototype

This folder contains the first browser-side prototype of the NumDash Level Hub.

## Current prototype features
- Editor-inspired dark/brown NumDash layout.
- Imports and validates NDL1–NDL4 binary level files in the browser.
- Stores imported levels locally in that browser using localStorage.
- Displays requested stars in silver and officially rated stars in gold.
- Separates the displayed silver and gold star totals.
- Downloads the original .ndl file or an NDH1 share package containing level metadata.

## Important limitations
This is not yet an online community service. Imports and rating edits are local to the current browser and are not visible to other people. The Rating Desk is intentionally marked as local prototype functionality; it is not secure moderation or a real admin system.

Before public sharing, the next stage needs a hosted API/database and authenticated administrator access. The server should own the authoritative `rated` boolean and `officialStars` value. Public submissions should begin with `rated: false`; their requested star value should be shown in silver. When an administrator rates a level, the official value can differ from the requested value and should be shown in gold. Client-submitted data must never be allowed to set the authoritative rated state.

## File formats
- `.ndl`: existing NumDash NDL1–NDL4 level serialization.
- `.ndhub`: JSON package (NDH1) containing level metadata and a base64-encoded .ndl payload.

## Hosting
The page is designed as a static page and can be hosted with GitHub Pages when Pages is enabled for the repository/branch. Public uploads, moderation, cross-user persistence, accounts, and USB transfer are not implemented in this prototype.
