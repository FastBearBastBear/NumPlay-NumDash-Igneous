-- The private levels bucket stores both binary .ndl files and generated PNG thumbnails.
-- Keep the existing private visibility and 1 MiB size limit; permit PNG alongside NDL bytes.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['application/octet-stream', 'image/png']
WHERE id = 'levels';
