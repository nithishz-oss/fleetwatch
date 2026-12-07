-- Allow "Must last for" and "Back to normal after" to be as short as 5 seconds.
ALTER TABLE health_profiles DROP CONSTRAINT health_profiles_sustain_seconds_check;
ALTER TABLE health_profiles DROP CONSTRAINT health_profiles_recovery_seconds_check;
ALTER TABLE health_profiles ADD CONSTRAINT health_profiles_sustain_seconds_check CHECK (sustain_seconds BETWEEN 5 AND 1800);
ALTER TABLE health_profiles ADD CONSTRAINT health_profiles_recovery_seconds_check CHECK (recovery_seconds BETWEEN 5 AND 1800);
