/** Shared definition of the JudgeTrust system network, used by the landing hero,
 *  the auth panel, the product preview and the Overview page. */

export type NodeId = "dataset" | "target" | "judge" | "engine" | "human" | "reliability";

export type NodeStatus =
  | "connected"
  | "disconnected"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "attention"
  | "idle";

export interface NetworkNodeDef {
  id: NodeId;
  label: string;
  /** Position in the 3D scene. The 2D fallback projects x/y. */
  position: [number, number, number];
  /** One-line explanation of the node's role (shown on click). */
  role: string;
}

export interface NodeState {
  status: NodeStatus;
  detail: string;
  href?: string;
  hrefLabel?: string;
}

export type NodeStates = Partial<Record<NodeId, NodeState>>;

export const NETWORK_NODES: NetworkNodeDef[] = [
  {
    id: "dataset",
    label: "Dataset",
    position: [-3.0, 0.9, 0.2],
    role: "The prompts you test with, plus optional reference answers and context. Versioned and checksummed so runs are reproducible.",
  },
  {
    id: "target",
    label: "Target Model",
    position: [-1.1, 1.9, -0.4],
    role: "The model you are evaluating. It answers every prompt in the dataset, running locally through Ollama.",
  },
  {
    id: "judge",
    label: "Judge Model",
    position: [1.5, 1.6, 0.3],
    role: "A second LLM that grades each answer against your criteria. It's useful, but it can be wrong, biased or overconfident.",
  },
  {
    id: "engine",
    label: "Evaluation Engine",
    position: [0.1, 0.1, 0.0],
    role: "Runs target and judge calls one at a time on your CPU, saves every result as it goes, and never turns an error into a pass.",
  },
  {
    id: "human",
    label: "Human Verification",
    position: [-1.6, -1.6, 0.4],
    role: "You label a sample of cases yourself, without seeing the judge's verdict first. These labels are the ground truth for checking the judge.",
  },
  {
    id: "reliability",
    label: "Reliability Analysis",
    position: [1.9, -1.3, -0.2],
    role: "Compares judge verdicts with your labels: agreement, kappa, confidence intervals, calibration and bias, with honest sample sizes.",
  },
];

export const NETWORK_EDGES: [NodeId, NodeId][] = [
  ["dataset", "target"],
  ["dataset", "engine"],
  ["target", "engine"],
  ["judge", "engine"],
  ["engine", "human"],
  ["engine", "reliability"],
  ["human", "reliability"],
  ["judge", "reliability"],
];

export const NODE_BY_ID = Object.fromEntries(NETWORK_NODES.map((n) => [n.id, n])) as Record<
  NodeId,
  NetworkNodeDef
>;

export type Tone = "success" | "warning" | "error" | "accent" | "neutral" | "cyan";

export const STATUS_TONE: Record<NodeStatus, Tone> = {
  connected: "success",
  ready: "success",
  completed: "success",
  running: "cyan",
  attention: "warning",
  disconnected: "error",
  failed: "error",
  idle: "neutral",
};

export const STATUS_LABEL: Record<NodeStatus, string> = {
  connected: "Connected",
  disconnected: "Disconnected",
  ready: "Ready",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  attention: "Needs attention",
  idle: "Idle",
};

export function isConnected(id: NodeId, other: NodeId | null): boolean {
  if (!other) return false;
  return NETWORK_EDGES.some(([a, b]) => (a === id && b === other) || (b === id && a === other));
}
