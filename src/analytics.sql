-- Run as the database owner after creating the dedicated rescue_analytics login.
CREATE SCHEMA IF NOT EXISTS rescue_analytics;
REVOKE ALL ON SCHEMA rescue_analytics FROM PUBLIC;
CREATE OR REPLACE VIEW rescue_analytics.demo WITH (security_barrier=true) AS
  SELECT tenant FROM rescue.demo_state WHERE singleton;
CREATE OR REPLACE VIEW rescue_analytics.sessions WITH (security_barrier=true) AS
  SELECT s.id,s.tenant,s.payload,s.version,s.updated
  FROM rescue.sessions s JOIN rescue_analytics.demo d ON d.tenant=s.tenant;
GRANT USAGE ON SCHEMA rescue_analytics TO rescue_analytics;
GRANT SELECT ON rescue_analytics.demo, rescue_analytics.sessions TO rescue_analytics;
