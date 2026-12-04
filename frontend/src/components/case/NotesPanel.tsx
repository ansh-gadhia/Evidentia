import { NotebookPen } from "lucide-react";
import { useState } from "react";
import { useAddNote, useNotes } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/input";

export function NotesPanel({ caseId }: { caseId: string }) {
  const { data: notes } = useNotes(caseId);
  const addNote = useAddNote(caseId);
  const [body, setBody] = useState("");

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 pt-6">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="Add an investigation note…"
            aria-label="Investigation note"
          />
          <Button
            disabled={!body || addNote.isPending}
            onClick={() => addNote.mutate(body, { onSuccess: () => setBody("") })}
          >
            Add note
          </Button>
        </CardContent>
      </Card>
      <div className="space-y-2">
        {notes?.length === 0 && (
          <Card>
            <EmptyState
              icon={NotebookPen}
              title="No notes yet"
              hint="Keep a contemporaneous record of investigative steps — notes are timestamped automatically."
            />
          </Card>
        )}
        {notes?.map((n) => (
          <Card key={n.id}>
            <CardContent className="pt-4">
              <p className="whitespace-pre-wrap text-sm">{n.body}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {new Date(n.created_at).toLocaleString()}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
