-- In a multi-receipt delete the first row trigger can refresh the owner's
-- revision before the anchor's cascade removes it. Check the final state.
ALTER TABLE "BelegIndexStand" ALTER CONSTRAINT "BelegIndexStand_anchorId_fkey"
  DEFERRABLE INITIALLY DEFERRED;
