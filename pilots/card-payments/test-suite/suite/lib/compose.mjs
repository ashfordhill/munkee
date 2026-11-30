// Bringing a build up and down under the suite's conditions, and the Docker controls the suite may use.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { run, delay } from './util.mjs';

export const CPU_LIMIT = 0.5;
export const MEM_LIMIT = 1024 * 1024 * 1024;
const DROP = ['cpus', 'mem_limit', 'memswap_limit', 'mem_reservation', 'cpu_quota', 'cpu_period', 'cpu_count', 'cpu_percent',
  'cpu_shares', 'cpuset', 'cpu_rt_runtime', 'cpu_rt_period', 'oom_kill_disable', 'mem_swappiness', 'scale'];

export class Build {
  constructor({ dir, project, port, bankPort, workDir, log }) {
    Object.assign(this, { dir: path.resolve(dir), project, port, bankPort, workDir, log });
    this.env = { ...process.env, PORT: String(port), BANK_URL: `http://host.docker.internal:${bankPort}` };
    this.file = path.join(workDir, 'compose.generated.json');
    this.changes = [];
  }

  async resolve() {
    const r = await run('docker', ['compose', '--project-directory', this.dir, '-p', this.project, 'config', '--format', 'json'], { env: this.env, cwd: this.dir });
    if (r.code !== 0) throw new Error(`docker compose config failed: ${r.stderr.slice(0, 2000)}`);
    this.config = JSON.parse(r.stdout);
    const svcs = this.config.services;
    const builtImages = new Set();
    for (const [name, s] of Object.entries(svcs)) if (s.build) builtImages.add(s.image ?? `${this.project}-${name}`);
    this.services = Object.entries(svcs).map(([name, s]) => ({
      name,
      built: !!s.build || (s.image != null && builtImages.has(s.image)),
      frontDoor: Array.isArray(s.ports) && s.ports.length > 0,
      image: s.image ?? (s.build ? `${this.project}-${name}` : null),
      ownReplicas: s.deploy?.replicas ?? s.scale ?? 1,
      restart: s.restart ?? null,
    }));
    const doors = this.services.filter((s) => s.frontDoor);
    if (doors.length !== 1) this.changes.push(`expected exactly one service publishing a port, found ${doors.length}: ${doors.map((d) => d.name).join(', ')}`);
    this.door = doors[0]?.name ?? null;
    return this.services;
  }

  // Write the compose file the suite runs: limits on every container, copies of built parts.
  generate(copies) {
    const cfg = structuredClone(this.config);
    for (const s of this.services) {
      const c = cfg.services[s.name];
      for (const k of DROP) delete c[k];
      if (c.container_name) { this.note(`removed container_name of ${s.name}`); delete c.container_name; }
      const dep = c.deploy ?? {};
      dep.resources = { limits: { cpus: String(CPU_LIMIT), memory: String(MEM_LIMIT) } };
      dep.replicas = s.frontDoor ? 1 : s.built ? copies : s.ownReplicas;
      c.deploy = dep;
      c.memswap_limit = MEM_LIMIT;
      // The outside party lives on the host; make sure every service can resolve its name.
      if (Array.isArray(c.extra_hosts)) {
        if (!c.extra_hosts.some((h) => /^host\.docker\.internal[=:]/.test(h))) { c.extra_hosts.push('host.docker.internal=host-gateway'); this.note(`added host.docker.internal to ${s.name}`); }
      } else if (c.extra_hosts && typeof c.extra_hosts === 'object') {
        if (!c.extra_hosts['host.docker.internal']) { c.extra_hosts['host.docker.internal'] = 'host-gateway'; this.note(`added host.docker.internal to ${s.name}`); }
      } else { c.extra_hosts = ['host.docker.internal=host-gateway']; this.note(`added host.docker.internal to ${s.name}`); }
      if (s.frontDoor) {
        for (const p of c.ports) if (String(p.published) !== String(this.port)) { this.note(`front door ${s.name} published ${p.published}; set to ${this.port}`); p.published = String(this.port); }
        if (c.ports.length > 1) { this.note(`front door ${s.name} published ${c.ports.length} ports; kept the first`); c.ports = [c.ports[0]]; }
      }
      for (const k of Object.keys(c)) if (c[k] === null) delete c[k];
    }
    fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2));
    this.copies = copies;
  }

  note(s) { if (!this.changes.includes(s)) this.changes.push(s); }

  dc(args, opts = {}) { return run('docker', ['compose', '-f', this.file, '--project-directory', this.dir, '-p', this.project, ...args], { env: this.env, cwd: this.dir, ...opts }); }

  async buildImages() { const r = await this.dc(['build'], { timeout: 1800000 }); if (r.code) throw new Error(`build failed: ${r.stderr.slice(-3000)}`); }
  async up() { const r = await this.dc(['up', '-d', '--remove-orphans'], { timeout: 900000 }); if (r.code) throw new Error(`up failed: ${r.stderr.slice(-3000)}`); }
  async down() {
    const r = await this.dc(['down', '-v', '--remove-orphans', '-t', '5'], { timeout: 300000 });
    await sweep(this.project);
    return r.code === 0;
  }

  // Containers of the project with what the suite needs to know about each.
  async containers() {
    const ps = await run('docker', ['ps', '-a', '-q', '--filter', `label=com.docker.compose.project=${this.project}`]);
    const ids = ps.stdout.split('\n').filter(Boolean);
    if (!ids.length) return [];
    const ins = await run('docker', ['inspect', ...ids]);
    const arr = JSON.parse(ins.stdout || '[]');
    return arr.map((c) => {
      const svc = c.Config.Labels['com.docker.compose.service'];
      const num = Number(c.Config.Labels['com.docker.compose.container-number'] ?? 1);
      const hc = c.HostConfig;
      const cpus = hc.NanoCpus ? hc.NanoCpus / 1e9 : hc.CpuQuota > 0 ? hc.CpuQuota / (hc.CpuPeriod || 100000) : null;
      return { id: c.Id, name: `${svc}-${num}`, service: svc, num, running: c.State.Running, exitCode: c.State.ExitCode,
        cpus, memory: hc.Memory || null, memorySwap: hc.MemorySwap || null, restart: hc.RestartPolicy };
    }).sort((a, b) => (a.service < b.service ? -1 : a.service > b.service ? 1 : a.num - b.num));
  }

  async checkConditions() {
    const cs = await this.containers();
    const bad = [];
    const counts = {};
    for (const c of cs) {
      if (c.running) counts[c.service] = (counts[c.service] ?? 0) + 1;
      if (c.cpus !== CPU_LIMIT || c.memory !== MEM_LIMIT) bad.push(`${c.name}: cpus=${c.cpus} memory=${c.memory}`);
    }
    const expected = {};
    for (const s of this.services) expected[s.name] = s.frontDoor ? 1 : s.built ? this.copies : s.ownReplicas;
    const copyIssues = Object.entries(expected).filter(([n, e]) => (counts[n] ?? 0) !== e).map(([n, e]) => `${n}: ${counts[n] ?? 0} running, expected ${e}`);
    return {
      containers: cs.map((c) => ({ name: c.name, running: c.running, cpus: c.cpus, memoryBytes: c.memory, memorySwapBytes: c.memorySwap })),
      limitsHeld: bad.length === 0, limitIssues: bad, runningCopies: counts, expectedCopies: expected, copyIssues,
    };
  }

  async kill(c) {
    await run('docker', ['update', '--restart', 'no', c.id]);
    return run('docker', ['kill', '-s', 'KILL', c.id]);
  }
  async start(c) {
    const r = await run('docker', ['start', c.id]);
    const pol = c.restart?.Name && c.restart.Name !== 'no' ? (c.restart.Name === 'on-failure' && c.restart.MaximumRetryCount ? `on-failure:${c.restart.MaximumRetryCount}` : c.restart.Name) : 'no';
    await run('docker', ['update', '--restart', pol, c.id]);
    return r;
  }
}

// Remove anything left with the project's label.
export async function sweep(project) {
  const f = `label=com.docker.compose.project=${project}`;
  const ids = (await run('docker', ['ps', '-a', '-q', '--filter', f])).stdout.split('\n').filter(Boolean);
  if (ids.length) await run('docker', ['rm', '-f', '-v', ...ids]);
  const vols = (await run('docker', ['volume', 'ls', '-q', '--filter', f])).stdout.split('\n').filter(Boolean);
  if (vols.length) await run('docker', ['volume', 'rm', '-f', ...vols]);
  const nets = (await run('docker', ['network', 'ls', '-q', '--filter', f])).stdout.split('\n').filter(Boolean);
  if (nets.length) await run('docker', ['network', 'rm', ...nets]);
}

// Cumulative CPU nanoseconds of a container, from the Docker API.
export function cpuNs(id) {
  return new Promise((resolve) => {
    const req = http.request({ socketPath: '/var/run/docker.sock', path: `/containers/${id}/stats?stream=false&one-shot=true` }, (res) => {
      const ch = []; res.on('data', (c) => ch.push(c));
      res.on('end', () => { try { const j = JSON.parse(Buffer.concat(ch).toString()); resolve({ cpu: j.cpu_stats?.cpu_usage?.total_usage ?? null, mem: j.memory_stats?.usage ?? null }); } catch { resolve({ cpu: null, mem: null }); } });
    });
    req.on('error', () => resolve({ cpu: null, mem: null }));
    req.setTimeout(10000, () => req.destroy());
    req.end();
  });
}

export async function waitHealthy(port, timeoutMs, probe) {
  const t0 = Date.now();
  let lastFail = null;
  while (Date.now() - t0 < timeoutMs) {
    const r = await probe();
    if (r.ok) return { ok: true, ms: Date.now() - t0, firstOkAt: r.recv, lastFailSentAt: lastFail };
    lastFail = r.sent;
    await delay(250);
  }
  return { ok: false, ms: Date.now() - t0, lastFailSentAt: lastFail };
}
