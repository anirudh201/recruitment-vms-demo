"""Read DM&I's LinkedIn follower count on this PC and send it to the hosted VMS.

LinkedIn shows the count to normal connections but blocks hosting servers (Render), so a PC reads it
and pushes it. Run by a Windows scheduled task (see push-linkedin.bat):
    .venv\\Scripts\\python -m app.push_linkedin
Needs in backend/.env: VMS_API_URL (e.g. https://recruitment-vms-demo.onrender.com) and LINKEDIN_PUSH_SECRET
(the same value as on the Render backend).
"""
import os
import sys

import httpx

from app.company import fetch_followers  # also loads backend/.env


def main() -> int:
    api = os.getenv("VMS_API_URL", "").strip().rstrip("/")
    secret = os.getenv("LINKEDIN_PUSH_SECRET", "")
    if not api or not secret:
        print("Set VMS_API_URL and LINKEDIN_PUSH_SECRET in backend/.env")
        return 2
    followers = fetch_followers()
    if followers is None:
        print("LinkedIn did not share the count right now; nothing sent.")
        return 1
    # the free Render backend may be asleep: allow time for it to wake up
    response = httpx.post(f"{api}/company/linkedin/push", json={"followers": followers},
                          headers={"X-Linkedin-Secret": secret}, timeout=120)
    print(f"{followers} followers -> {response.status_code} {response.text[:200]}")
    return 0 if response.status_code == 200 else 1


if __name__ == "__main__":
    sys.exit(main())
