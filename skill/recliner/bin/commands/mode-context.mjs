import { readJson } from '../../lib/store.mjs';
import { writeModeContext, compactModeContext, loadModeCatalog, loadObjectiveCatalog, ASSURANCE_MODES } from '../../lib/modes.mjs';

export const describe = 'mode-context [<runId>] [--creative-mode id] [--audience-objective id] [--assurance-mode id] | --list: resolve or list creative modes and objectives';
export default async function ([runId], flags) {
  if (flags.list || !runId) {
    return {
      audienceObjectives: loadObjectiveCatalog().map((o) => ({ id: o.id, label: o.label, viewerBehavior: o.viewerBehavior })),
      creativeModes: loadModeCatalog().map((m) => ({ id: m.id, label: m.label, oneLine: m.oneLine, whenToUse: m.whenToUse })),
      assuranceModes: ASSURANCE_MODES,
    };
  }
  const brief = readJson(runId, 'brief.json');
  if (!brief) throw new Error(`No brief.json in run ${runId}. Submit a brief first.`);
  const config = readJson(runId, 'config.json', {});
  const ctx = writeModeContext(runId, brief, config, {
    creativeMode: flags['creative-mode'] ?? flags.creativeMode,
    audienceObjective: flags['audience-objective'] ?? flags.audienceObjective,
    assuranceMode: flags['assurance-mode'] ?? flags.assuranceMode,
  });
  return { runId, ...compactModeContext(ctx), file: 'mode_context.json' };
}
