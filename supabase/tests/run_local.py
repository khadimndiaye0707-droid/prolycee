"""Crée un Postgres jetable et exécute les suites SQL, sans accès à Supabase.

python supabase/tests/run_local.py --pg-bin /chemin/vers/postgresql/bin
Les binaires doivent inclure pgcrypto. N'utilise aucune URL de base existante.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('--pg-bin', required=True, type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
bindir = args.pg_bin.resolve()


def call(name, *arguments, **kwargs):
    try:
        return subprocess.run([str(bindir / name), *map(str, arguments)], check=True, **kwargs)
    except subprocess.CalledProcessError as exc:
        if exc.stderr:
            print(exc.stderr.decode() if isinstance(exc.stderr, bytes) else exc.stderr, file=sys.stderr)
        raise


with tempfile.TemporaryDirectory(prefix='prolycee-sql-') as tmp:
    data = Path(tmp) / 'data'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = str(sock.getsockname()[1])
    call('initdb', '-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8', stdout=subprocess.DEVNULL)
    with (Path(tmp) / 'postgres.log').open('w') as log:
        server = subprocess.Popen([str(bindir / 'postgres'), '-D', str(data), '-h', '127.0.0.1', '-p', port, '-k', ''], stdout=log, stderr=log)
        env = dict(os.environ, PROLYCEE_PSQL=str(bindir / 'psql'), PROLYCEE_PGHOST='127.0.0.1', PROLYCEE_PGPORT=port)
        conn = ['-h', '127.0.0.1', '-p', port, '-U', 'postgres']
        try:
            for attempt in range(100):
                ready = subprocess.run([str(bindir / 'pg_isready'), *conn], capture_output=True)
                if ready.returncode == 0:
                    break
                if server.poll() is not None:
                    raise RuntimeError((Path(tmp) / 'postgres.log').read_text())
                time.sleep(0.1)
            else:
                raise RuntimeError('Le Postgres de test ne répond pas')
            call('createdb', *conn, 't')
            def sql_file(path):
                call('psql', *conn, '-d', 't', '-v', 'ON_ERROR_STOP=1', '-f', path, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            sql_file(root / 'supabase/tests/mock_supabase.sql')
            sql_file(root / 'supabase/live_schema.sql')
            for name in ['securite.py', 'isolation.py', 'auto.py', 'suivi.py', 'hardening.py']:
                print('\n==', name, flush=True)
                subprocess.run([sys.executable, str(root / 'supabase/tests' / name)], env=env, check=True)

            def snapshot(database='t'):
                tables = ['roster', 'live_games', 'live_players', 'live_answers', 'live_secrets',
                          'live_xp_awards', 'quizzes', 'progressions', 'app_config',
                          'access_grants', 'access_attempts', 'profiles', 'storage.objects', 'storage.buckets']
                values = [f"'{table}',(select jsonb_agg(t order by to_jsonb(t)::text) from {table} t)" for table in tables]
                query = 'select jsonb_build_object(' + ','.join(values) + ')'
                result = call('psql', *conn, '-d', database, '-qAt', '-c', query, capture_output=True, text=True)
                return json.loads(result.stdout)
            before = snapshot()
            sql_file(root / 'supabase/live_schema.sql')
            assert snapshot() == before, 'La réapplication du schéma modifie les données existantes'
            print('OK   migration relancée : données existantes identiques', flush=True)

            dump = Path(tmp) / 'backup.dump'
            call('pg_dump', *conn, '-d', 't', '-Fc', '-f', dump)
            call('createdb', *conn, 't_restore')
            call('pg_restore', *conn, '-d', 't_restore', '--no-owner', '--exit-on-error', dump, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            assert snapshot('t_restore') == before, 'La restauration ne retrouve pas les données'
            print('OK   sauvegarde complète restaurée dans une seconde base : données identiques', flush=True)
        finally:
            server.terminate()
            server.wait(timeout=15)
