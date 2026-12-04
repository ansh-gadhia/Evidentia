import { Download, Loader2, PackageOpen } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/api/client";
import { useExportObjects } from "@/api/hooks";
import { b64ToBytes, downloadBytes } from "@/api/files";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, MonoCell } from "@/components/ui/data-table";
import { Select } from "@/components/ui/input";
import { formatBytes } from "@/lib/utils";

const PROTOS = ["http", "smb", "tftp", "imf", "dicom", "ftp-data"];

export function ExportObjectsView({ evidenceId }: { evidenceId?: string }) {
  const [proto, setProto] = useState("http");
  const exp = useExportObjects(evidenceId);

  return (
    <div className="space-y-3">
      <Card className="flex flex-wrap items-center gap-2 p-3 text-sm">
        <PackageOpen className="h-4 w-4 text-primary" />
        <span className="font-medium">Export objects</span>
        <Select
          fieldSize="sm"
          value={proto}
          aria-label="Object protocol"
          onChange={(e) => setProto(e.target.value)}
          className="w-28"
        >
          {PROTOS.map((p) => <option key={p} value={p}>{p.toUpperCase()}</option>)}
        </Select>
        <Button size="sm" onClick={() => exp.mutate(proto)} disabled={!evidenceId || exp.isPending}>
          {exp.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Extract
        </Button>
        <span className="text-xs text-muted-foreground">
          Carve files transferred over the wire (downloads, uploads, attachments).
        </span>
      </Card>

      {exp.isError && <p className="text-xs text-destructive">{problemMessage(exp.error)}</p>}

      {exp.data && (
        <DataTable
          columns={[
            {
              key: "filename",
              header: "Filename",
              className: "break-all",
              render: (o) => <MonoCell>{o.filename}</MonoCell>,
            },
            {
              key: "size",
              header: "Size",
              align: "right",
              render: (o) => (
                <MonoCell>
                  {formatBytes(o.size)}
                  {o.truncated ? " (truncated)" : ""}
                </MonoCell>
              ),
            },
            {
              key: "save",
              header: "Save",
              align: "right",
              render: (o) => (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  onClick={() => downloadBytes(b64ToBytes(o.content_b64), o.filename)}
                >
                  <Download className="h-3.5 w-3.5" /> Save
                </Button>
              ),
            },
          ]}
          rows={exp.data.objects}
          rowKey={(_, i) => String(i)}
          emptyMessage="No objects of this type in the capture."
          footer={
            <span>
              {exp.data.objects.length} object{exp.data.objects.length === 1 ? "" : "s"} from{" "}
              {exp.data.proto.toUpperCase()}
            </span>
          }
        />
      )}
    </div>
  );
}
