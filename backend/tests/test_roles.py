"""What each role may do (the seed used for new databases; existing ones get it by migration)."""
from app.seed_roles import ROLE_PERMISSION_CODES


def test_tas_can_submit_and_move_candidates():
    tas = ROLE_PERMISSION_CODES["Recruiter"]
    assert {"candidates.submit", "candidates.status.update", "candidates.view"} <= tas
    assert "clients.manage" not in tas            # a TAS still cannot change clients
