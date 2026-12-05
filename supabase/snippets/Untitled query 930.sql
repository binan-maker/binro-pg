SELECT pg_get_functiondef(
  'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)'::regprocedure
);