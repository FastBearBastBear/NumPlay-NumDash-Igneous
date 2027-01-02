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
The page is now configured to connect to the NumDash Level Hub Supabase project. Email/password authentication, pending submissions, published community browsing/downloads, and administrator moderation are wired to the hosted backend. The local browser library and its Rating Desk remain separate; local rating edits do not change community ratings.

The Supabase schema is applied to the hosted project and the browser client is configured in `config.js` using only the public publishable key. The database owns publication status and official ratings; clients cannot directly set either. Requested stars are shown in silver, official ratings in gold, and an unrated level displays no stars.

## File formats
- `.ndl`: existing NumDash NDL1–NDL4 level serialization.
- `.ndhub`: JSON package (NDH1) containing level metadata and a base64-encoded .ndl payload. Imported share packages do not establish official ratings.
- `.ndhb`: local-library backup (NDHB1) containing each stored level and its local metadata. Restoring replaces the current browser library.

## Hosting
The page is designed as a static page and can be hosted with GitHub Pages when Pages is enabled for the repository/branch. Public uploads, live moderation, cross-user persistence, and accounts are implemented against Supabase but still need end-to-end browser testing. USB transfer is not implemented. The Supabase schema is not active until it is applied to a project and the site integration is built.
