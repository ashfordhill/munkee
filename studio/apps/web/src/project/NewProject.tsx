/** Names and creates a new, empty project, then opens it. */
import { Alert, Button, Group, Stack, TextInput } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { ConfigurationDialog } from "../components/ConfigurationDialog.tsx";
import { api } from "./api.ts";
import { useProject } from "./store.ts";

export function NewProject({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>(),
    [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const allowed = !!name.trim();
  const create = async () => {
    if (!allowed || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(undefined);
    try {
      const project = await api.createProject(name.trim());
      await useProject.getState().open(project.id);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create the project.");
      setSaving(false);
      busy.current = false;
    }
  };
  return (
    <ConfigurationDialog
      title="Create a project"
      size="lg"
      onClose={() => {
        if (!busy.current) onClose();
      }}
      footer={
        <Group justify="flex-end">
          <Button variant="default" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            color="cyan.9"
            disabled={!allowed || saving}
            loading={saving}
            onClick={() => void create()}
            rightSection={<IconArrowRight size={16} />}
          >
            Create project
          </Button>
        </Group>
      }
    >
      <Stack gap="lg">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <TextInput
            label="Project name"
            value={name}
            maxLength={80}
            required
            disabled={saving}
            data-autofocus
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </form>
        {error ? (
          <Alert color="red" title="Could not create project">
            {error}
          </Alert>
        ) : null}
      </Stack>
    </ConfigurationDialog>
  );
}
