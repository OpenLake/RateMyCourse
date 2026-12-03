-- Add sentiment_label to reviews

ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS sentiment_label TEXT;

ALTER TABLE reviews
  ADD CONSTRAINT reviews_sentiment_label_check
  CHECK (
    sentiment_label IS NULL OR
    sentiment_label IN ('positive', 'negative', 'neutral')
  );
