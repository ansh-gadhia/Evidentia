import { Compass, Construction } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function ModulePlaceholder({ title, phase }: { title: string; phase: string }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Card className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <span className="bg-brand flex h-16 w-16 items-center justify-center rounded-2xl text-white shadow-glow">
          <Construction className="h-8 w-8" />
        </span>
        <div>
          <p className="text-lg font-semibold">Coming in {phase}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            This module is part of the implementation roadmap. The analyzer backend and result
            dashboards land in {phase}.
          </p>
        </div>
      </Card>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 text-center">
      <div className="text-gradient text-7xl font-bold tracking-tight">404</div>
      <div>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">This page does not exist or has moved.</p>
      </div>
      <Button asChild variant="outline">
        <Link to="/">
          <Compass className="h-4 w-4" /> Back to dashboard
        </Link>
      </Button>
    </div>
  );
}
