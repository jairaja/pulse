"""Real concurrent sessions; only an empty, disposable Docker DB named pulse-release-*.

Apply migrations and pgTAP/Auth test bootstrap first. No hosted endpoint/credentials accepted.
Leaves synthetic rows behind: destroy the disposable container afterwards. Not a load benchmark.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
import subprocess
from threading import Barrier
from uuid import uuid4

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--container', required=True)
args = parser.parse_args()
if not args.container.startswith('pulse-release-'):
    parser.error('Only an explicitly named pulse-release-* disposable container is allowed.')
env = dict(os.environ)
for key in ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH']:
    env.pop(key, None)
command = ['docker', '--host=unix:///var/run/docker.sock', 'exec', '-i', '-u', 'postgres', args.container,
           'psql', '-qAt', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres']

def sql(source, check=True):
    result = subprocess.run(command, input=source, text=True, capture_output=True, env=env, timeout=30)
    if check and result.returncode:
        raise RuntimeError(result.stderr)
    return result

assert sql('select (select count(*) from auth.users)+(select count(*) from public.questions);').stdout.strip() == '0', 'Database must be empty of application users/questions.'
account, author, session, question, candidate, announcement, challenge = [str(uuid4()) for _ in range(7)]
credential, device_hash, binding, request_hash = ['a' * 64, 'b' * 64, 'c' * 64, 'd' * 64]
translations = json.dumps({code: {'title': 'Synthetic update', 'body': 'Concurrent test only.'}
                           for code in ['en', 'zh-Hans', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'ur']})
sql(f"""
begin;
insert into auth.users(id,email,email_confirmed_at) values ('{account}','race-admin@example.test',now()),('{author}','race-author@example.test',now());
insert into private.account_sessions(account_id,session_id,installation_id,started_at,last_active_at)
 values('{account}','{session}',public.register_installation('{credential}',null,'{device_hash}'),now(),now());
insert into private.community_roles(user_id,role) values('{account}','admin');
insert into public.questions(id,question_text,asked_on,status) values('{question}','Should cities plant more trees?',(now() at time zone 'utc')::date,'live');
insert into public.question_submissions(id,author_id,question_text) values('{candidate}','{author}','Should libraries open later?');
insert into private.announcements(id,status,translations) values('{announcement}','draft','{translations}');
insert into private.device_attestation_challenges(id,credential_hash,device_hash,purpose,binding,request_hash)
 values('{challenge}','{credential}','{device_hash}','vote','{binding}','{request_hash}');
commit;
""")

def race(make_query):
    barrier = Barrier(16)
    def action(_):
        barrier.wait(timeout=20)
        return sql(make_query(), check=False)
    with ThreadPoolExecutor(max_workers=16) as pool:
        return list(pool.map(action, range(16)))

results = {}
votes = race(lambda: f"select status from public.submit_vote('{credential}','{account}','{question}','YES','{uuid4()}','{session}');")
assert all(r.returncode == 0 for r in votes), [r.stderr for r in votes if r.returncode]
assert sum(r.stdout.strip() == 'ACCEPTED' for r in votes) == 1
assert sum(r.stdout.strip() == 'ALREADY_VOTED' for r in votes) == 15
assert sql('select count(*) from public.votes;').stdout.strip() == '1'
results['daily_vote'] = {'accepted': 1, 'duplicate': 15}
upvotes = race(lambda: f"select public.accept_brewing_upvote('{account}','{session}','{credential}','{device_hash}','{candidate}')->>'status';")
assert all(r.returncode == 0 for r in upvotes), [r.stderr for r in upvotes if r.returncode]
assert sum(r.stdout.strip() == 'ACCEPTED' for r in upvotes) == 1
assert sql('select count(*) from public.submission_votes;').stdout.strip() == '1'
results['brewing_upvote'] = {'accepted': 1, 'duplicate': 15}
tokens = race(lambda: f"select public.consume_device_attestation_challenge('{challenge}','{credential}','{device_hash}',null,null,'vote','{binding}','{request_hash}');")
assert all(r.returncode == 0 for r in tokens)
assert sum(r.stdout.strip() == 't' for r in tokens) == 1
results['integrity_consumption'] = {'accepted': 1, 'replay_rejected': 15}
claims = json.dumps({'sub': account, 'session_id': session, 'role': 'authenticated'})
edits = race(lambda: f"""set request.jwt.claim.sub='{account}'; set request.jwt.claims='{claims}';
select public.admin_save_announcement('{announcement}',1,'{translations}',now(),null,false,'Concurrent reviewed edit','{account}');""")
assert sum(r.returncode == 0 for r in edits) == 1
assert all(r.returncode == 0 or 'This announcement changed.' in r.stderr for r in edits)
results['announcement_revision'] = {'accepted': 1, 'stale_rejected': 15}
archived = str(uuid4())
sql(f"""insert into private.community_rules_acceptances(user_id,version)
select '{account}',version from private.community_rules_versions where active;
insert into public.question_submissions(id,author_id,question_text,submitted_on,status,published_at)
values('{archived}','{account}','Should public gardens be shared?',current_date-10,'archived',now()-interval '10 days');""")
ask_barrier = Barrier(16)
def ask_action(index):
    ask_barrier.wait(timeout=20)
    if index % 2:
        return sql(f"select public.reactivate_brewing_question('{account}','{session}','{credential}','{device_hash}','{archived}','{uuid4()}');", check=False)
    return sql(f"select public.accept_brewing_submission('{account}','{session}','{credential}','{device_hash}','Should schools open later?','{uuid4()}',null);", check=False)
with ThreadPoolExecutor(max_workers=16) as pool:
    asks = list(pool.map(ask_action, range(16)))
assert sum(r.returncode == 0 for r in asks) == 1
assert all(r.returncode == 0 or 'already submitted a question today' in r.stderr for r in asks)
assert sql(f"select count(*) from private.question_ask_days where account_id='{account}' and asked_on=current_date;").stdout.strip() == '1'
results['new_question_or_reactivation'] = {'accepted': 1, 'quota_rejected': 15}
print(json.dumps({'sessions_per_race': 16, 'results': results}, indent=2))
