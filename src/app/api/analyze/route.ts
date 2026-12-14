import { runAnalysis } from "./handler";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request): Promise<Response> {
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    // 잘못된 JSON은 null로 넘겨 handler가 400을 돌려주게 한다.
  }
  const result = await runAnalysis(body);
  return Response.json(result.body, { status: result.status });
}
