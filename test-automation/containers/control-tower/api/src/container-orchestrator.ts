import Docker from 'dockerode';
import { v4 as uuidv4 } from 'uuid';

export interface JobSpec {
  job_id: string;
  pack_ref: PackRef;
  runbook_id: string;
  test_mode: 'scripted' | 'ai-driven';
  target: TargetSpec;
  secrets_profile_id?: string;
  llm?: LlmSpec;
  debug?: boolean;
  timeout?: number;
}

export interface PackRef {
  type: 'local' | 'git';
  repo_root_id?: string;
  subdir?: string;
  url?: string;
  ref?: string;
  pack_path?: string;
}

export interface TargetSpec {
  mode: 'remote' | 'local_compose';
  url?: string;
  compose_file?: string;
  services?: string[];
  healthcheck?: {
    url: string;
    timeout: number;
  };
}

export interface LlmSpec {
  provider: 'openai' | 'anthropic' | 'custom';
  model: string;
  api_key_secret?: string;
  base_url?: string;
}

export interface RepoRoot {
  root_id: string;
  name: string;
  host_path: string;
  container_mount_path: string;
}

export class ContainerOrchestrator {
  private docker: Docker;
  private sharedDir: string;
  private sharedDirHost: string;
  private internalToken: string;
  private networkName: string;
  private jobsCollection: any;

  constructor(sharedDir: string, internalToken: string, networkName: string = 'control-tower-network', jobsCollection?: any) {
    this.docker = new Docker({ socketPath: '/var/run/docker.sock' });
    this.sharedDir = sharedDir;
    // Convert container path to host path - assumes we're running in docker-compose with ./shared:/shared
    this.sharedDirHost = process.env.SHARED_DIR_HOST || '/Users/spark110/workspaces/moltbot/test-automation/shared';
    this.internalToken = internalToken;
    this.networkName = networkName;
    this.jobsCollection = jobsCollection;
  }

  async launchTestRunner(
    job: JobSpec,
    repoRoot: RepoRoot | null,
    secrets: Record<string, string>
  ): Promise<string> {
    const runId = job.job_id;
    const artifactsDir = `${this.sharedDir}/runs/${runId}`;

    const env = this.buildEnvironment(job, repoRoot, secrets);
    const mounts = this.buildMounts(job, repoRoot, artifactsDir);

    console.log(`[ContainerOrchestrator] Launching runner for job: ${runId}`);

    const container = await this.docker.createContainer({
      Image: 'test-runner-v2:latest',
      name: `test-runner-${runId}`,
      Env: env,
      HostConfig: {
        Binds: mounts,
        NetworkMode: this.networkName,
        AutoRemove: false,
        Memory: 2 * 1024 * 1024 * 1024, // 2GB
        CpuQuota: 100000, // 1 CPU
      },
      AttachStdout: true,
      AttachStderr: true,
      Labels: {
        'moltbot-run': runId,
        'moltbot-component': 'test-runner',
        'created-at': new Date().toISOString(),
      },
    });

    await container.start();

    console.log(`[ContainerOrchestrator] Container started: ${container.id}`);

    this.monitorContainer(container, runId);

    return container.id;
  }

  private buildEnvironment(
    job: JobSpec,
    repoRoot: RepoRoot | null,
    secrets: Record<string, string>
  ): string[] {
    const env: string[] = [
      `RUN_ID=${job.job_id}`,
      `CONTROL_TOWER_API_URL=http://control-tower-api:3000`,
      `CONTROL_TOWER_INTERNAL_TOKEN=${this.internalToken}`,
      `TEST_MODE=${job.test_mode}`,
      `RUNBOOK_ID=${job.runbook_id}`,
      `ARTIFACTS_DIR=/shared/runs/${job.job_id}`,
      `SCREENSHOT_POLICY=on-failure`,
      `VIDEO_POLICY=on-failure`,
      `TRACE_POLICY=on-failure`,
    ];

    if (job.pack_ref.type === 'local') {
      env.push(`PACK_TYPE=local`);
      const packPath = job.pack_ref.subdir 
        ? `/workspace/${job.pack_ref.subdir}`
        : '/workspace';
      env.push(`PACK_LOCAL_PATH=${packPath}`);
    } else {
      env.push(`PACK_TYPE=git`);
      env.push(`PACK_GIT_URL=${job.pack_ref.url}`);
      env.push(`PACK_GIT_REF=${job.pack_ref.ref || 'main'}`);
      if (job.pack_ref.pack_path) {
        env.push(`PACK_GIT_PATH=${job.pack_ref.pack_path}`);
      }
    }

    if (job.target.mode === 'remote' && job.target.url) {
      env.push(`TARGET_URL=${job.target.url}`);
    }

    for (const [key, value] of Object.entries(secrets)) {
      env.push(`${key}=${value}`);
    }

    return env;
  }

  private buildMounts(
    job: JobSpec,
    repoRoot: RepoRoot | null,
    artifactsDir: string
  ): string[] {
    const mounts: string[] = [
      `${this.sharedDirHost}:/shared`,
    ];

    if (job.pack_ref.type === 'local' && repoRoot) {
      mounts.push(`${repoRoot.host_path}:/workspace:ro`);
    }

    return mounts;
  }

  private async monitorContainer(container: Docker.Container, runId: string): Promise<void> {
    container.wait(async (err, data) => {
      if (err) {
        console.error(`[ContainerOrchestrator] Container error for ${runId}:`, err);
      } else {
        console.log(`[ContainerOrchestrator] Container exited for ${runId}:`, data);
      }

      // Update job status in database
      if (this.jobsCollection) {
        try {
          const status = data?.StatusCode === 0 ? 'completed' : 'failed';
          await this.jobsCollection.updateOne(
            { job_id: runId },
            { 
              $set: { 
                status,
                completed_at: new Date().toISOString(),
                exit_code: data?.StatusCode
              } 
            }
          );
          console.log(`[ContainerOrchestrator] Updated job ${runId} status to ${status}`);
        } catch (error) {
          console.error(`[ContainerOrchestrator] Failed to update job status for ${runId}:`, error);
        }
      }

      // Clean up container
      await this.cleanupContainer(container, runId);
    });
  }

  private async cleanupContainer(container: Docker.Container, runId: string): Promise<void> {
    try {
      console.log(`[ContainerOrchestrator] Cleaning up container for ${runId}`);
      await container.remove({ force: true });
      console.log(`[ContainerOrchestrator] Container removed for ${runId}`);
    } catch (error) {
      console.error(`[ContainerOrchestrator] Failed to cleanup container for ${runId}:`, error);
    }
  }

  async stopContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId);
      await container.stop({ t: 10 });
      await container.remove({ force: true });
      console.log(`[ContainerOrchestrator] Stopped and removed container: ${containerId}`);
    } catch (error) {
      console.error(`[ContainerOrchestrator] Failed to stop container ${containerId}:`, error);
    }
  }

  async cleanupOrphanedContainers(): Promise<void> {
    try {
      const containers = await this.docker.listContainers({
        all: true,
        filters: {
          label: ['moltbot-component=test-runner'],
        },
      });

      for (const containerInfo of containers) {
        const createdAt = containerInfo.Labels['created-at'];
        if (createdAt) {
          const age = Date.now() - new Date(createdAt).getTime();
          const maxAge = 24 * 60 * 60 * 1000; // 24 hours

          if (age > maxAge) {
            console.log(`[ContainerOrchestrator] Removing orphaned container: ${containerInfo.Id}`);
            const container = this.docker.getContainer(containerInfo.Id);
            await container.remove({ force: true });
          }
        }
      }
    } catch (error) {
      console.error('[ContainerOrchestrator] Failed to cleanup orphaned containers:', error);
    }
  }

  async getContainerLogs(containerId: string): Promise<string> {
    try {
      const container = this.docker.getContainer(containerId);
      const logs = await container.logs({
        stdout: true,
        stderr: true,
        tail: 1000,
      });
      return logs.toString();
    } catch (error) {
      console.error(`[ContainerOrchestrator] Failed to get logs for ${containerId}:`, error);
      return '';
    }
  }
}
