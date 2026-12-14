"""Hourly email alert about what team members changed on the website.

Run by .github/workflows/activity-alerts.yml. It asks the database for activity_digest()
(supabase/members.sql): counts only, never names, emails or saved words, because the result is
posted on the public GitHub repository. When something worth checking happened, it adds a
comment to the open "Website activity alerts" issue, and GitHub emails everyone watching the
repository. The issue's body remembers how far the last check got (a hidden marker).

Environment: SUPABASE_URL, SUPABASE_KEY (the public values from config.js), GITHUB_TOKEN,
GITHUB_REPOSITORY ("owner/repo"); optional GITHUB_API (for tests), SITE_URL.
"""
import json
import os
import re
import sys
import urllib.request

MARKER = re.compile(r"<!-- phrag-activity log=(\d+) save=(\d+) -->")
TITLE = "Website activity alerts"

# Worth an email on their own. Everything else is routine and only alerts when there's a lot.
NOTABLE = {
    "member_added": "{n} member{s} added",
    "member_removed": "{n} member{s} removed",
    "request_approved": "{n} access request{s} approved",
    "report_deleted": "{n} map report{s} deleted for good",
    "hidden": "{n} Neighborhood photo{s} or comment{s} hidden",
    "restored": "{n} hidden photo{s} or comment{s} put back",
    "blocked": "{n} account{s} blocked",
    "unblocked": "{n} account{s} unblocked",
    "herd_removed": "{n} cow herd{s} removed",
    "site_event_deleted": "{n} treatment or check record{s} deleted",
    "treatment_outcome_changed": "{n} change{s} to someone else's treatment result",
}
ROUTINE = {
    "report_verified": "map report decisions", "report_rejected": "map report decisions",
    "report_unverified": "map report decisions", "post_approved": "Neighborhood photos approved",
    "reports_dismissed": "reports dismissed", "kept_hidden": "items kept hidden",
    "auto_hidden": "items hidden automatically", "emails_viewed": "looks at posters' emails",
    "request_declined": "access requests declined",
}
ROUTINE_ALERT = 25   # this many routine actions in one hour is unusual enough to mention


def call(url, method="GET", body=None, headers=None):
    req = urllib.request.Request(url, method=method, headers=headers or {},
                                 data=None if body is None else json.dumps(body).encode())
    if body is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=30) as r:
        text = r.read().decode()
        return json.loads(text) if text else None


def plural(template, n):
    return template.format(n=n, s="" if n == 1 else "s")


def summary(d):
    """The comment text, or None when nothing is worth an email."""
    lines, routine = [], {}
    if d["saves"]:
        keys = ", ".join(d["keys"][:25]) + ("…" if len(d["keys"]) >= 25 else "")
        lines.append(f"- {plural('{n} page edit{s}', d['saves'])} by {'1 person' if d['savers'] == 1 else str(d['savers']) + ' people'} ({keys})")
    for action, n in sorted(d["actions"].items()):
        if action in NOTABLE:
            lines.append("- " + plural(NOTABLE[action], n))
        else:
            label = ROUTINE.get(action, action.replace("_", " "))
            routine[label] = routine.get(label, 0) + n
    total_routine = sum(routine.values())
    if not lines and total_routine < ROUTINE_ALERT:
        return None
    if routine:
        lines.append("- Routine: " + ", ".join(f"{n} {label}" for label, n in sorted(routine.items())))
    site = os.environ.get("SITE_URL", "").rstrip("/")
    where = f"[My account]({site}/login.html#activity-log)" if site else "My account"
    return ("**Website activity since the last check**\n\n" + "\n".join(lines) + "\n\n"
            f"{plural('{n} team member{s}', d['people'])} acted, not counting automatic actions. If any of this wasn't expected, an editor can see "
            f"who did what on {where} > **Activity log** (and **Previous versions** on the page for edits). "
            "An owner can take someone's access away in Supabase (Table Editor > `member_emails`).")


def main():
    api = os.environ.get("GITHUB_API", "https://api.github.com").rstrip("/")
    repo = os.environ["GITHUB_REPOSITORY"]
    gh = {"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"], "Accept": "application/vnd.github+json"}
    sb_url, sb_key = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_KEY"]
    sb = {"apikey": sb_key, "Authorization": "Bearer " + sb_key}

    issues = call(f"{api}/repos/{repo}/issues?state=open&per_page=100", headers=gh) or []
    issue = next((i for i in issues if i.get("body") and MARKER.search(i["body"]) and "pull_request" not in i), None)
    m = MARKER.search(issue["body"]) if issue else None
    after = {"p_after_log": int(m.group(1)), "p_after_save": int(m.group(2))} if m else {}
    d = call(f"{sb_url}/rest/v1/rpc/activity_digest", "POST", after, sb)
    marker = f"<!-- phrag-activity log={d['last_log']} save={d['last_save']} -->"
    intro = ("GitHub emails everyone watching this repository when a comment is added here. Each comment "
             "sums up what team members changed on the website in the last hour (counts only; names are on "
             "the website's Activity log, for editors). Keep this issue open; the hidden line below "
             "remembers how far the last check got.\n\n")

    if not issue:
        call(f"{api}/repos/{repo}/issues", "POST", {"title": TITLE, "body": intro + marker}, gh)
        print("Created the alerts issue; starting from the current activity.")
        return
    text = summary(d)
    if text:
        call(f"{api}/repos/{repo}/issues/{issue['number']}/comments", "POST", {"body": text}, gh)
        print("Posted an alert:\n" + text)
    else:
        print("Nothing worth an email.", json.dumps(d))
    if m and (int(m.group(1)), int(m.group(2))) != (d["last_log"], d["last_save"]):
        call(f"{api}/repos/{repo}/issues/{issue['number']}", "PATCH", {"body": MARKER.sub(marker, issue["body"])}, gh)


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        # A database that hasn't run the new members.sql has no activity_digest yet: not a failure.
        if e.code == 404 and "activity_digest" in e.url:
            print("activity_digest isn't in the database yet (run supabase/members.sql).")
            sys.exit(0)
        print(f"HTTP {e.code} from {e.url}: {e.read().decode()[:300]}")
        sys.exit(1)
