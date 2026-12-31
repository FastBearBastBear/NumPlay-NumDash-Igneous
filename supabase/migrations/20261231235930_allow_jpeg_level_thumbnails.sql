-- Generated Level Hub snapshots are stored as JPEG to reduce storage usage.
-- Keep PNG enabled for existing and manually uploaded thumbnails.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['application/octet-stream', 'image/png', 'image/jpeg']
WHERE id = 'levels';
