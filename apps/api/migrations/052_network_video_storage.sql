-- Videos are streamed in bounded chunks. The original shared 12 MB constraint
-- accidentally rejected videos after a successful transfer. Images and PDFs
-- retain their limit; video storage is checked against available disk capacity.
ALTER TABLE network_files DROP CONSTRAINT network_files_size_bytes_check;
ALTER TABLE network_files ADD CONSTRAINT network_files_size_bytes_check
  CHECK (size_bytes >= 1 AND
    (mime_type IN ('video/mp4', 'video/webm') OR size_bytes <= 12582912));
