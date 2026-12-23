# NumDash Level Hub prototype

This folder contains the first browser-side prototype of the NumDash Level Hub.

## Current prototype features
- Editor-inspired dark/brown NumDash layout.
- Imports and validates NDL1–NDL4 binary level files in the browser.
- Stores imported levels locally in that browser using localStorage
- Edits level names, creator names, and descriptions; removes levels from the local library
- Detects duplicate `.ndl` imports by comparing the actual file bytes
- Backs up and restores the complete local library using `.ndhb` backup files
- Leaves star displays empty when no requested or official rating exists.
- Displays requested stars in silver and officially rated stars in gold.
- Separates the displayed silver and gold star totals.
- Downloads the original .ndl file or an NDH1 share package containing level metadata.

## Important limitations
This is not yet an online community service. Imports and rating edits are local to the current browser and are not visible to other people. The Rating Desk is intentionally marked as local prototype functionality; it is not secure moderation or a real admin system.

An initial Supabase schema and setup guide now live in [supabase/](supabase/README.md). The schema defines accounts, private level-file storage, pending submissions, owner permissions, and admin-only moderation/rating functions. It is a foundation only; it has not yet been applied to a live project or connected to this page. Before public sharing, the next stage needs a hosted API/database and authenticated administrator access. The server should own the authoritative `rated` boolean and `officialStars` value. Public submissions should begin with `rated: false`; their requested star value should be shown in silver. When an administrator rates a level, the official value can differ from the requested value and should be shown in gold. Client-submitted data must never be allowed to set the authoritative rated state.

## File formats
- `.ndl`: existing NumDash NDL1–NDL4 level serialization.
- `.ndhub`: JSON package (NDH1) containing level metadata and a base64-encoded .ndl payload. Imported share packages do not establish official ratings.
- `.ndhb`: local-library backup (NDHB1) containing each stored level and its local metadata. Restoring replaces the current browser library.

## Hosting
The page is designed as a static page and can be hosted with GitHub Pages when Pages is enabled for the repository/branch. Public uploads, live moderation, cross-user persistence, accounts, and USB transfer are not implemented in this prototype. The Supabase schema is not active until it is applied to a project and the site integration is built.
