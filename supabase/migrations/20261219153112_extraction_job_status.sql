-- Phase 5: a 'processing' state for the AI extraction job on documents.
--
-- Its own migration because a new enum value can't be used in the transaction that adds it,
-- and 20261219153114_ai_extraction.sql uses it in functions and data fixes.

alter type public.extraction_status add value if not exists 'processing' after 'queued';
