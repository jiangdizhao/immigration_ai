import { schoolCommercialRouteHandler } from "@/lib/school-commercial/runtime";

type Context = {
  params: Promise<{ projectId: string; schoolApplicationId: string }>;
};
export async function GET(request: Request, context: Context) {
  const { projectId, schoolApplicationId } = await context.params;
  return schoolCommercialRouteHandler(request, projectId, schoolApplicationId);
}
export async function POST(request: Request, context: Context) {
  const { projectId, schoolApplicationId } = await context.params;
  return schoolCommercialRouteHandler(request, projectId, schoolApplicationId);
}
