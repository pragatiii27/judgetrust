import { useState } from "react";
import { NetworkView } from "@/components/three/NetworkView";
import { NodeInfoCard } from "@/components/three/NodeInfoCard";
import type { NodeId } from "@/components/three/networkModel";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useActiveRuns, useOverviewStats } from "@/lib/evalQueries";
import { useAppSettings, useOllamaStatus } from "@/lib/queries";
import { deriveSystemState } from "@/lib/systemState";

/** System network driven by live state. Particles flow only while a run is actually executing. */
export function SystemNetworkCard() {
  const { data: ollama } = useOllamaStatus();
  const { data: settings } = useAppSettings();
  const { data: stats } = useOverviewStats();
  const { data: activeRuns } = useActiveRuns();
  const states = deriveSystemState(ollama, settings, { stats, activeRuns });
  const [selected, setSelected] = useState<NodeId | null>(null);
  const [hovered, setHovered] = useState<NodeId | null>(null);
  const runActive = !!activeRuns?.some((r) => r.status === "running");

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-0">
        <CardTitle>System</CardTitle>
        <CardDescription>Live status of each part. Click a node to inspect it.</CardDescription>
      </CardHeader>
      <div className="relative h-[380px]">
        <NetworkView
          variant="workspace"
          states={states}
          selectedId={selected}
          hoveredId={hovered}
          onSelect={setSelected}
          onHover={setHovered}
          flowing={runActive}
        />
        {selected && <NodeInfoCard id={selected} state={states[selected]} onClose={() => setSelected(null)} className="absolute right-4 top-4" />}
      </div>
    </Card>
  );
}
