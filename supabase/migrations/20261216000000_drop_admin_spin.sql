-- NOT YET APPLIED. Run once the spin-code version of the app is live: removes the first version's admin-spins
-- functions, so only a player with their spin code can spin their wheel.
drop function if exists public.lms_wheel_notify(uuid, uuid);
drop function if exists public.lms_wheel_spin(uuid, uuid);
drop function if exists public.lms_wheel_check(uuid, uuid);
