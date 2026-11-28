/** Loads the current project into the lane canvas workspace and flushes pending writes on leave. */
import { Button, Loader } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Workspace } from "../canvas/Workspace.tsx";
import "./design-view.css";
import { NewProject } from "./NewProject.tsx";
import { projectFromUrl, useProject } from "./store.ts";

export function DesignView() {
  const status = useProject((s) => s.status);
  const error = useProject((s) => s.error);
  const projectId = useProject((s) => s.loaded?.project.id);
  const open = useProject((s) => s.open);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (useProject.getState().status === "idle") void open(projectFromUrl());
  }, [open]);

  useEffect(() => {
    const flush = () => void useProject.getState().flushEdits();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  if (status === "error") {
    return (
      <div className="empty-view" role="alert">
        <h1>Couldn't load the design</h1>
        <p>{error}</p>
        <Button mt="md" onClick={() => void open(projectFromUrl())}>
          Try again
        </Button>
      </div>
    );
  }
  if (status === "empty") {
    return (
      <div className="empty-view">
        <h1>No projects yet</h1>
        <p>A project holds one design. Make one to start drawing.</p>
        <Button mt="md" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
          New project
        </Button>
        {creating ? <NewProject onClose={() => setCreating(false)} /> : null}
      </div>
    );
  }
  if (!projectId || status === "loading") {
    return (
      <div className="view-loading" role="status">
        <Loader size="sm" /> Loading design…
      </div>
    );
  }
  return <Workspace key={projectId} />;
}
