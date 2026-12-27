-- Expression indexes include historical records without copying their text to another table.
CREATE FUNCTION rialfi_prose(raw text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT trim(regexp_replace(
    regexp_replace(
      lower(normalize(translate(raw, U&'\200B\200C\200D\2060\FEFF', ''), NFKC)),
      'https?://[^[:space:]]+|[@#][[:alnum:]_]+', ' ', 'g'),
    '[^[:alnum:]]+', ' ', 'g'));
$$;

-- Unique four-word fragments. Repeating a slogan cannot inflate overlap.
CREATE FUNCTION rialfi_grams(raw text) RETURNS text[] LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  WITH tokens AS (SELECT string_to_array(public.rialfi_prose(raw), ' ') AS w)
  SELECT ARRAY(SELECT DISTINCT md5(array_to_string(w[i:i+3], ' '))
               FROM tokens, LATERAL generate_series(1,cardinality(w)-3) i);
$$;

-- Containment rather than Jaccard, so appending a paragraph does not hide a copied passage.
CREATE FUNCTION rialfi_overlap(a text[], b text[]) RETURNS real LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN count(*) >= 12 THEN count(*)::real / least(cardinality(a),cardinality(b)) ELSE 0 END
  FROM (SELECT unnest(a) INTERSECT SELECT unnest(b)) shared;
$$;

-- Compare X status IDs independently of handle or tracking URL. Preserve path case and
-- meaningful queries for arbitrary hosts. Never fetch an evidence URL on the server.
CREATE FUNCTION rialfi_evidence(link text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE
    WHEN link ~* '^https://(www\.|mobile\.)?(x\.com|twitter\.com)/([a-z0-9_]+|i/web)/status(es)?/[0-9]+([/?#]|$)'
      THEN 'x:' || substring(link FROM '(?i)/status(?:es)?/([0-9]+)')
    WHEN link ~* '^https://(www\.)?(github\.com|gitlab\.com|codeberg\.org)/[^/?#]+/[^/?#]+/?([?#]|$)'
      THEN regexp_replace(lower(split_part(split_part(link,'?',1),'#',1)), '(\.git)?/?$', '')
    ELSE regexp_replace(split_part(link,'#',1), '/+$', '')
  END;
$$;

CREATE INDEX rialfi_post_grams ON submissions USING gin (rialfi_grams(content_text));
CREATE INDEX rialfi_proof_grams ON contributions USING gin (rialfi_grams(description)) WHERE status <> 'rejected';
CREATE INDEX rialfi_proof_links ON contributions (rialfi_evidence(evidence)) WHERE status <> 'rejected';
