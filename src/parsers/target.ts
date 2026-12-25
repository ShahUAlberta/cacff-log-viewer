import type { Target } from '../types';
import { isObject, str } from './content';

/**
 * Works out what a tool call acted on, in a form a non-expert view can use:
 * "read this file", "ran this command", "opened this web address".
 * Tool names differ between Claude Code, the Claude website and cloud sessions, so this is by pattern.
 */
export function toolTarget(name: string | undefined, input: unknown, appName?: string): Target | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase();
  const o = isObject(input) ? input : {};
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = str(o[k]);
      if (v && v.trim()) return v.trim().slice(0, 500);
    }
    return undefined;
  };
  const path = pick('file_path', 'path', 'notebook_path', 'filename');

  if (n === 'bash' || n === 'shell' || n.endsWith('__bash') || n === 'execute_command' || n === 'run_command') {
    const cmd = pick('command', 'cmd');
    return cmd ? { action: 'run', value: cmd } : undefined;
  }
  if (n === 'write' || n === 'create_file' || n === 'notebookedit') return path ? { action: 'write', value: path } : undefined;
  if (n === 'edit' || n === 'multiedit' || n === 'str_replace' || n === 'str_replace_editor' || n === 'str_replace_based_edit_tool') {
    return path ? { action: 'edit', value: path } : undefined;
  }
  if (n === 'read' || n === 'view' || n === 'cat') return path ? { action: 'read', value: path } : undefined;
  if (n === 'webfetch' || n === 'web_fetch' || n === 'fetch') {
    const url = pick('url');
    return url ? { action: 'fetch', value: url } : undefined;
  }
  if (n === 'websearch' || n === 'web_search' || n === 'grep' || n === 'glob' || n === 'toolsearch') {
    const q = pick('query', 'pattern', 'q');
    return q ? { action: 'search', value: q } : undefined;
  }
  if (n === 'task' || n === 'agent') {
    const d = pick('description', 'prompt');
    return d ? { action: 'agent', value: d } : undefined;
  }
  // Tools from a connected app, for example mcp__Gmail__search_threads.
  const mcp = /^mcp__([^_].*?)__(.+)$/.exec(name);
  const app = appName ?? (mcp ? mcp[1].replace(/_/g, ' ') : undefined);
  if (app) return { action: 'app', value: `${app}: ${mcp ? mcp[2] : name}` };
  if (path) return { action: 'other', value: path };
  return undefined;
}
