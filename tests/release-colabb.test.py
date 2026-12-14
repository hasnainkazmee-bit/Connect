"""Release gates using local fixtures; never invoke Docker, curl or a live host."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location('release_colabb', ROOT / 'tools/release-colabb.py')
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)


class NetworkReleaseChecks(unittest.TestCase):
    def test_video_storage_migration_and_constraint_are_required(self):
        valid = {'migrationApplied': True, 'videoSizeConstraint': True}
        with patch.object(release, 'output', return_value=json.dumps(valid)):
            self.assertEqual(release.check_media_schema()['mediaMigration'], '052_network_video_storage.sql')
        for invalid in [{**valid, 'migrationApplied': False}, {**valid, 'videoSizeConstraint': False}, {}]:
            with self.subTest(invalid=invalid), patch.object(release, 'output', return_value=json.dumps(invalid)):
                with self.assertRaisesRegex(RuntimeError, 'Video storage schema'):
                    release.check_media_schema()

    def test_company_type_migration_and_unclassified_default_are_required(self):
        valid = {'migrationApplied': True, 'default': "''::text"}
        with patch.object(release, 'output', return_value=json.dumps(valid)) as output:
            self.assertEqual(release.check_company_type_schema()['companyTypeDefault'], 'unclassified')
        self.assertIn('044_company_business_types.sql', output.call_args.args[0][-1])
        for invalid in [{**valid, 'migrationApplied': False}, {**valid, 'default': "'Installer'::text"}, {}]:
            with self.subTest(invalid=invalid), patch.object(release, 'output', return_value=json.dumps(invalid)):
                with self.assertRaisesRegex(RuntimeError, 'unclassified default'):
                    release.check_company_type_schema()

    def test_schema_requires_recorded_migration_and_all_tables_and_acl_functions(self):
        state = {'migrationApplied': True, 'notificationMigrationApplied': True,
                 'learningMigrationApplied': True, 'recommendationTheme': True,
                 'likesPreference': True, 'missingTables': [], 'missingFunctions': []}
        with patch.object(release, 'output', return_value=json.dumps(state)) as output:
            self.assertEqual(release.check_network_schema()['networkMigration'], '043_network_post_types.sql')
        command = output.call_args.args[0]
        self.assertEqual(command[:4], ['docker', 'exec', release.DB, 'psql'])
        self.assertIn('ON_ERROR_STOP=1', command)
        for name in ('043_network_post_types.sql', '053_network_reaction_notifications.sql', '056_recommendation_learning.sql',
                     *release.NETWORK_TABLES, *release.NETWORK_FUNCTIONS):
            self.assertIn(name, command[-1])
        for invalid, message in [
            ({**state, 'migrationApplied': False}, 'has not been applied'),
            ({**state, 'notificationMigrationApplied': False}, 'notification migration is missing'),
            ({**state, 'likesPreference': False}, 'notification migration is missing'),
            ({**state, 'learningMigrationApplied': False}, 'learning schema is incomplete'),
            ({**state, 'recommendationTheme': False}, 'learning schema is incomplete'),
            ({**state, 'missingTables': ['network_post_files']}, 'network_post_files'),
            ({**state, 'missingFunctions': ['network_can_read_post(uuid,uuid,boolean)']}, 'network_can_read_post'),
            ({'migrationApplied': True, 'notificationMigrationApplied': True, 'likesPreference': True}, 'incomplete'),
        ]:
            with self.subTest(invalid=invalid), patch.object(release, 'output', return_value=json.dumps(invalid)):
                with self.assertRaisesRegex(RuntimeError, message):
                    release.check_network_schema()

    def test_rfp_schema_requires_migration_tables_acl_and_award_integrity(self):
        state = {'migrationApplied': True, 'missingTables': [], 'missingFunctions': [], 'selectionConstraint': True,
                 'deliveryLink': True, 'mailPreference': True}
        with patch.object(release, 'output', return_value=json.dumps(state)) as output:
            self.assertEqual(release.check_rfp_schema()['rfpMigration'], '051_connected_rfp_workflow.sql')
        query = output.call_args.args[0][-1]
        for name in ('051_connected_rfp_workflow.sql', *release.RFP_TABLES, *release.RFP_FUNCTIONS, 'rfp_selected_proposal_same_rfp', 'source_rfp_id', 'rfp_email'):
            self.assertIn(name, query)
        for invalid, message in [
            ({**state, 'migrationApplied': False}, 'has not been applied'),
            ({**state, 'missingTables': ['rfp_files']}, 'rfp_files'),
            ({**state, 'missingFunctions': ['rfp_can_read(uuid,uuid)']}, 'rfp_can_read'),
            ({**state, 'selectionConstraint': False}, 'incomplete'),
            ({**state, 'deliveryLink': False}, 'incomplete'),
            ({**state, 'mailPreference': False}, 'incomplete'),
            ({'migrationApplied': True}, 'incomplete'),
        ]:
            with self.subTest(invalid=invalid), patch.object(release, 'output', return_value=json.dumps(invalid)):
                with self.assertRaisesRegex(RuntimeError, message):
                    release.check_rfp_schema()

    def rfp_assets(self):
        return {
            '/api/rfps': json.dumps({'rfps': []}),
            '/network/rfps': '<html><title>Colabb</title><script src="/assets/main.js"></script><link href="/assets/main.css"></html>',
            '/assets/main.js': 'const page=()=>import("./rfp.js");',
            '/assets/main.css': '.rfp-root{display:block}',
            '/assets/rfp.js': 'const api="/rfps/"+id+"/proposal/submit";import"./rfp.css";',
            '/assets/rfp.css': '.rfp-detail{display:grid}',
        }

    def test_rfp_guest_gate_and_real_proposal_chunk_are_required(self):
        assets = self.rfp_assets()
        with patch.object(release, 'output', return_value='401') as output, patch.object(release, 'request', side_effect=assets.__getitem__) as request:
            self.assertEqual(release.check_rfp_http(), {'rfpGuestStatus': 200, 'rfpAsset': '/assets/rfp.js'})
        self.assertEqual(output.call_args.args[0][-1], 'http://127.0.0.1:14100/api/rfps?view=invited')
        for asset in assets:
            self.assertEqual([c.args[0] for c in request.call_args_list].count(asset), 1)
        for status in ['200', '404', '500', '502']:
            with self.subTest(status=status), patch.object(release, 'output', return_value=status), patch.object(release, 'request', side_effect=assets.__getitem__) as request:
                with self.assertRaisesRegex(RuntimeError, 'must remain protected'):
                    release.check_rfp_http()
                self.assertNotIn('/network/rfps', [c.args[0] for c in request.call_args_list])
        for replacement, message in [('', 'static asset'), ('<!doctype html><html>fallback</html>', 'returned HTML'), ('const link="/network/rfps/";', 'do not include')]:
            with self.subTest(replacement=replacement), patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect={**assets, '/assets/rfp.js': replacement}.__getitem__):
                with self.assertRaisesRegex(RuntimeError, message):
                    release.check_rfp_http()

    def network_assets(self):
        return {
            '/api/network-v2/bootstrap': json.dumps({'viewer': {'id': None, 'can_publish': False, 'can_host': False}}),
            '/api/network-v2/posts': json.dumps({'items': []}),
            '/api/network-v2/communities': json.dumps({'items': []}),
            '/network': '<html><title>Colabb</title><script src="/assets/main.js"></script><link href="/assets/main.css"></html>',
            '/assets/main.js': 'const page=()=>import("./network.js");',
            '/assets/main.css': '.nw-root{display:block}',
            '/assets/network.js': 'const api="/network-v2"; const shared=()=>import("./main.js");',
        }

    def test_guest_gate_and_lazy_network_chunk_are_checked(self):
        assets = self.network_assets()
        with patch.object(release, 'output', return_value='401') as output, patch.object(release, 'request', side_effect=assets.__getitem__) as request:
            result = release.check_network_http()
        self.assertEqual(result, {'networkGuestStatus': 200, 'networkAsset': '/assets/network.js'})
        self.assertEqual([c.args[0] for c in request.call_args_list].count('/assets/main.js'), 1)
        self.assertIn('/assets/main.css', [c.args[0] for c in request.call_args_list])
        command = output.call_args.args[0]
        self.assertEqual(command[-1], 'http://127.0.0.1:14100/api/network-v2/drafts')
        self.assertNotIn('--fail', command)  # A required 401 is an expected HTTP response.
        self.assertNotIn('-H', command)  # The probe has no authenticated session.

    def test_guest_success_or_missing_upstream_cannot_pass(self):
        for status in ['200', '404', '502']:
            with self.subTest(status=status), patch.object(release, 'output', return_value=status), patch.object(release, 'request', side_effect=self.network_assets().__getitem__) as request:
                with self.assertRaisesRegex(RuntimeError, 'must remain protected'):
                    release.check_network_http()
                self.assertNotIn('/network', [c.args[0] for c in request.call_args_list])

    def test_public_reading_never_implies_guest_publishing_or_private_rfps(self):
        for viewer in [
            {'id': 'unexpected-user', 'can_publish': False, 'can_host': False},
            {'id': None, 'can_publish': True, 'can_host': False},
            {'id': None, 'can_publish': False, 'can_host': True},
        ]:
            assets = {**self.network_assets(), '/api/network-v2/bootstrap': json.dumps({'viewer': viewer})}
            with self.subTest(viewer=viewer), patch.object(release, 'request', side_effect=assets.__getitem__):
                with self.assertRaisesRegex(RuntimeError, 'without publishing privileges'):
                    release.check_network_http()
        for rfp in [
            {'visibility': 'invite_only', 'status': 'open'},
            {'visibility': 'public', 'status': 'draft'},
            {'visibility': 'public', 'status': 'open', 'canRespond': True},
            {'visibility': 'public', 'status': 'open', 'canManage': True},
        ]:
            assets = {**self.rfp_assets(), '/api/rfps': json.dumps({'rfps': [rfp]})}
            with self.subTest(rfp=rfp), patch.object(release, 'request', side_effect=assets.__getitem__):
                with self.assertRaisesRegex(RuntimeError, 'readable public briefs'):
                    release.check_rfp_http()

    def test_network_shared_static_dependencies_and_styles_are_checked(self):
        assets = self.network_assets()
        assets['/assets/network.js'] = 'import{a}from"./shared.js";import"./network.css";export{b}from"./reexport.js";'
        assets['/assets/shared.js'] = 'const api="/network-v2";import"./network.js";'
        assets['/assets/reexport.js'] = 'export const b=1;'
        assets['/assets/network.css'] = '.network{display:grid}'
        with patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect=assets.__getitem__) as request:
            self.assertEqual(release.check_network_http()['networkAsset'], '/assets/shared.js')
        visited = [c.args[0] for c in request.call_args_list]
        for path in assets:
            self.assertEqual(visited.count(path), 1)
        for path in ['/assets/shared.js', '/assets/network.css', '/assets/reexport.js']:
            with self.subTest(path=path), patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect={**assets, path: '<!doctype html><html>fallback</html>'}.__getitem__):
                with self.assertRaisesRegex(RuntimeError, 'returned HTML'):
                    release.check_network_http()

    def test_missing_lazy_bundle_and_stale_frontend_cannot_pass(self):
        for replacement, message in [
            ('', 'static asset'),
            ('<!doctype html><html>Colabb fallback</html>', 'returned HTML'),
            ('const legacy=true;', 'do not include Network'),
        ]:
            assets = {**self.network_assets(), '/assets/network.js': replacement}
            with self.subTest(replacement=replacement), patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect=assets.__getitem__):
                with self.assertRaisesRegex(RuntimeError, message):
                    release.check_network_http()

    def test_valid_javascript_can_contain_literal_html(self):
        assets = self.network_assets()
        assets['/assets/main.js'] += 'const template="<!doctype html><html>Colabb</html>";'
        with patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect=assets.__getitem__):
            self.assertEqual(release.check_network_http()['networkAsset'], '/assets/network.js')

    def test_network_route_must_return_a_colabb_entry_document(self):
        with patch.object(release, 'output', return_value='401'), patch.object(release, 'request', side_effect={**self.network_assets(), '/network': '<html>Colabb unavailable</html>'}.__getitem__):
            with self.assertRaisesRegex(RuntimeError, 'entry page'):
                release.check_network_http()

    feed_page = ('<link data-colabb-seo rel="canonical" href="https://colabb.sunhub.com/network"/>'
                 'Colabb — the solar industry network <a aria-label="Home">Home</a>'
                 '<script data-path="/network"></script>\n200')

    def test_existing_smoke_requires_network_checks(self):
        feed = patch.object(release, 'output', return_value=self.feed_page)
        feed.start()
        self.addCleanup(feed.stop)
        def response(path, cookie=None):
            if cookie:
                return '<img src="/assets/connect-icon.png">'
            return {
                '/hire': 'Colabb',
                '/api/jobs/provider-taxonomy': '{"directoryCredentials":[]}',
                '/api/jobs/providers': '{"providers":[{"on_colabb":true,"events":[]}],"total":1}',
            }[path]
        with patch.object(release, 'request', side_effect=response), patch.object(release, 'check_network_http', side_effect=RuntimeError('Network unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'Network unavailable'):
                release.smoke()
        with patch.object(release, 'request', side_effect=response), patch.object(release, 'check_network_http', return_value={}), patch.object(release, 'check_rfp_http', side_effect=RuntimeError('RFP unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'RFP unavailable'):
                release.smoke()
        for invalid in [None, {}, 'RE+ 2026']:
            def old_contract(path, cookie=None):
                if path == '/api/jobs/providers':
                    return json.dumps({'providers': [{'on_colabb': True, 'events': invalid}], 'total': 1})
                return response(path, cookie)
            with self.subTest(events=invalid), patch.object(release, 'request', side_effect=old_contract):
                with self.assertRaisesRegex(RuntimeError, 'event participation contract'):
                    release.smoke()

    def test_smoke_rejects_a_homepage_that_does_not_open_the_feed(self):
        for path in ['/', '/network']:
            for response in ['Unrelated page\n200', self.feed_page[:-3] + '301', self.feed_page[:-3] + '302',
                             self.feed_page.replace('/network"', '/account"', 1),
                             self.feed_page.replace('data-path="/network"', 'data-path="/"')]:
                def fetch(cmd):
                    return response if cmd[-1] == 'http://127.0.0.1:14100' + path else self.feed_page

                with self.subTest(path=path, response=response), patch.object(release, 'output', side_effect=fetch):
                    with self.assertRaisesRegex(RuntimeError, 'Colabb feed'):
                        release.smoke()

    def test_schema_failure_prevents_new_service_start_and_records_backup_boundary(self):
        for failed_check in ['check_network_schema', 'check_rfp_schema', 'check_media_schema']:
            previous, next_sha = 'a' * 40, 'b' * 40
            with tempfile.TemporaryDirectory() as directory:
                base, releases = Path(directory) / 'connect', Path(directory) / 'releases'
                base.mkdir()
                releases.mkdir()
                env = f'CONNECT_RELEASE={previous}\nCONNECT_WEB_UI=colabb\n'
                (base / '.env.production').write_text(env)
                (releases / f'colabb-{next_sha}.prepared.json').write_text(json.dumps({
                    'sha': next_sha, 'previous': previous, 'app': 'app-image', 'jobs': 'jobs-image',
                }))
                def image_output(command):
                    return 'app-image' if command[-1].startswith('connect-app:') else 'jobs-image'
                with contextlib.ExitStack() as stack:
                    stack.enter_context(patch.object(release, 'BASE', base))
                    stack.enter_context(patch.object(release, 'RELEASES', releases))
                    stack.enter_context(patch.object(release, 'check_current'))
                    stack.enter_context(patch.object(release, 'output', side_effect=image_output))
                    stack.enter_context(patch.object(release, 'run'))
                    composition = stack.enter_context(patch.object(release, 'composition'))
                    stack.enter_context(patch.object(release, 'await_ready'))
                    smoke = stack.enter_context(patch.object(release, 'smoke'))
                    stack.enter_context(patch.object(release, 'check_network_schema', return_value={}))
                    stack.enter_context(patch.object(release, 'check_company_type_schema', return_value={}))
                    stack.enter_context(patch.object(release, 'check_rfp_schema', return_value={}))
                    stack.enter_context(patch.object(release, 'check_media_schema', return_value={}))
                    stack.enter_context(patch.object(release, failed_check, side_effect=RuntimeError('Required schema is incomplete')))
                    stack.enter_context(patch.object(release.os, 'umask'))
                    stack.enter_context(patch('sys.argv', ['release-colabb.py', 'deploy', next_sha, '--expected', previous]))
                    stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
                    with self.assertRaisesRegex(RuntimeError, 'schema is incomplete'):
                        release.main()
                operations = [call.args for call in composition.call_args_list]
                self.assertEqual(operations[0], (next_sha, 'run', '--rm', '--no-deps', 'app', 'node', 'apps/api/dist/migrate.js'))
                self.assertNotIn((next_sha, 'up', '-d', '--no-deps', 'jobs', 'app'), operations)
                self.assertIn((previous, 'up', '-d', '--no-deps', 'jobs', 'app'), operations)
                smoke.assert_not_called()
                self.assertEqual((base / '.env.production').read_text(), env)
                metadata = json.loads(next(releases.glob('colabb-backup-*/release.json')).read_text())
                self.assertIn('052_network_video_storage.sql', metadata['database'])
                self.assertNotIn('041', metadata['database'])
                self.assertIn('Uploaded attachment bytes', metadata['excludedFromBackup'])
                self.assertIn('not backed up', metadata['excludedFromBackup'])
                self.assertIn('host only', metadata['backupScope'])


if __name__ == '__main__':
    unittest.main()
