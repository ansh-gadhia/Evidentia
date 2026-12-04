import { Download, FileText } from "lucide-react";
import { useState } from "react";
import { api } from "@/api/client";
import { useCreateReport, useReports } from "@/api/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";

const ALL_SECTIONS = ["executive_summary", "evidence", "timeline", "findings", "indicators", "appendices"];
const FORMATS = ["pdf", "html", "json"];

async function download(reportId: string, title: string, format: string) {
  const resp = await api.get(`/reports/${reportId}/download`, { responseType: "blob" });
  const url = URL.createObjectURL(resp.data as Blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPanel({ caseId }: { caseId: string }) {
  const { data: reports } = useReports(caseId);
  const createReport = useCreateReport(caseId);
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState("pdf");
  const [sections, setSections] = useState<string[]>(ALL_SECTIONS);

  const toggle = (s: string) =>
    setSections((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" /> Generate report
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              type="text"
              placeholder="Report title"
              aria-label="Report title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Select value={format} aria-label="Report format" onChange={(e) => setFormat(e.target.value)}>
              {FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_SECTIONS.map((s) => (
              <Chip key={s} active={sections.includes(s)} onClick={() => toggle(s)} className="capitalize">
                {s.replace("_", " ")}
              </Chip>
            ))}
          </div>
          <Button
            disabled={!title || createReport.isPending}
            onClick={() =>
              createReport.mutate(
                { title, format, sections },
                { onSuccess: () => setTitle("") },
              )
            }
          >
            Generate
          </Button>
        </CardContent>
      </Card>

      <Card>
        <div className="divide-y divide-border/50">
          {reports?.length === 0 && (
            <EmptyState
              icon={FileText}
              title="No reports generated yet"
              hint="Name a report above, pick its sections, and generate a deliverable PDF, HTML, or JSON."
            />
          )}
          {reports?.map((r) => (
            <div key={r.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <div>
                <div className="font-medium">{r.title}</div>
                <div className="text-xs text-muted-foreground">
                  {r.format.toUpperCase()} · {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant="secondary" className="capitalize">
                  {r.status}
                </Badge>
                {r.status === "ready" && (
                  <Button variant="outline" size="sm" onClick={() => download(r.id, r.title, r.format)}>
                    <Download className="h-4 w-4" /> Download
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
