-- Sign in with X fills the RialFi profile from X: name, picture, banner and bio.
ALTER TABLE social_identities ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE social_identities ADD COLUMN IF NOT EXISTS banner_url TEXT;
