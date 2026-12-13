import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { DatasetImportDialog } from "@/features/datasets/DatasetImportDialog";
import { QA_DATASET } from "./fixtures";
import { mockApi } from "./utils";

describe("dataset import", () => {
  it("previews, suggests a mapping and imports with the chosen mapping", async () => {
    const sent: FormData[] = [];
    mockApi((url, init) => {
      if (url.endsWith("/preview"))
        return {
          status: 200,
          body: {
            format: "csv",
            columns: ["question", "answer", "topic"],
            row_count: 2,
            sample_rows: [{ question: "2+2?", answer: "4", topic: "math" }],
            suggested_mapping: { prompt: "question", expected: "answer", context: null, metadata: ["topic"] },
            warnings: [],
          },
        };
      sent.push(init!.body as FormData);
      return { status: 201, body: QA_DATASET };
    });
    const onCreated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DatasetImportDialog open onOpenChange={() => {}} onCreated={onCreated} />
      </QueryClientProvider>,
    );
    await userEvent.upload(screen.getByLabelText("Choose dataset file"), new File(["question,answer,topic\n2+2?,4,math\n"], "qa.csv", { type: "text/csv" }));
    expect(await screen.findByText(/Detected/)).toHaveTextContent("2 rows");
    expect(screen.getByLabelText("Prompt (required)")).toHaveValue("question");
    expect(screen.getByLabelText("Expected answer")).toHaveValue("answer");
    expect(screen.getByLabelText("Dataset name")).toHaveValue("qa");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const mapping = JSON.parse(String(sent[0].get("mapping")));
    expect(mapping).toEqual({ prompt: "question", expected: "answer", context: null, metadata: ["topic"] });
  });

  it("shows parsing errors from the server", async () => {
    mockApi(() => ({ status: 422, body: { error: { code: "invalid_dataset", message: "1 row(s) have a different number of columns than the header (line 3).", details: [3] } } }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DatasetImportDialog open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    await userEvent.upload(screen.getByLabelText("Choose dataset file"), new File(["a,b\n1,2,3\n"], "bad.csv"));
    expect(await screen.findByRole("alert")).toHaveTextContent("line 3");
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });
});
