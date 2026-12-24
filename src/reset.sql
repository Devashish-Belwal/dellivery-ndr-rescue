-- Only the migration owner can provision/reset the credential.
CREATE TABLE IF NOT EXISTS rescue.demo_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  tenant text NOT NULL,
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  token_hash text CHECK (length(token_hash)=64),
  anchor uuid
);
REVOKE ALL ON rescue.demo_state FROM PUBLIC;

CREATE OR REPLACE FUNCTION rescue.activate_demo(
  old_generation uuid, new_tenant text, reset_token text, include_grader boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  prior text;
  first_id uuid;
  next_generation uuid := gen_random_uuid();
BEGIN
  SELECT tenant INTO prior FROM rescue.demo_state
    WHERE generation=old_generation
      AND token_hash=encode(sha256(convert_to(reset_token,'UTF8')),'hex')
    FOR UPDATE;
  IF prior IS NULL OR prior=new_tenant OR include_grader IS NULL THEN
    RAISE EXCEPTION 'Invalid reset request';
  END IF;
  LOCK TABLE rescue.sessions IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM rescue.sessions WHERE pending AND (include_grader OR tenant=prior))
    OR (SELECT count(*) FROM rescue.sessions WHERE tenant=new_tenant)<>2000
    OR EXISTS (SELECT FROM rescue.sessions WHERE tenant=new_tenant AND (version<>0 OR pending OR stopped))
  THEN RAISE EXCEPTION 'Unsafe reset' USING ERRCODE='P2001'; END IF;
  SELECT id INTO STRICT first_id FROM rescue.sessions WHERE tenant=new_tenant LIMIT 1;
  DELETE FROM rescue.sessions WHERE tenant<>new_tenant AND (include_grader OR tenant=prior);
  UPDATE rescue.demo_state SET tenant=new_tenant, anchor=first_id, generation=next_generation
    WHERE singleton;
  RETURN next_generation;
END;
$$;
REVOKE ALL ON FUNCTION rescue.activate_demo(uuid,text,text,boolean) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='rescue_runtime') THEN
    GRANT SELECT ON rescue.demo_state TO rescue_runtime;
    GRANT EXECUTE ON FUNCTION rescue.activate_demo(uuid,text,text,boolean) TO rescue_runtime;
  END IF;
END;
$$;
