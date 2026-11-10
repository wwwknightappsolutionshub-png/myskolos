-- Track when a platform operator last read each school-admin chat thread (unread badge).

ALTER TABLE platform_chat_threads
  ADD COLUMN IF NOT EXISTS platform_read_at TIMESTAMPTZ;
