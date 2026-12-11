-- Least-privilege login for the API using IAM auth (the rds_iam role exists only on AWS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'karobar_app') THEN
    CREATE ROLE karobar_app LOGIN;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rds_iam') THEN
    GRANT rds_iam TO karobar_app;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO karobar_app;
GRANT SELECT, INSERT ON users TO karobar_app;
