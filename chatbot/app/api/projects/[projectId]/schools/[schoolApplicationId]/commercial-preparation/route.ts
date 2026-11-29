import { commercialPreparationHandler } from "@/lib/school-commercial/preparation/runtime";

type Context = {
  params: Promise<{ projectId: string; schoolApplicationId: string }>;
};

export async function GET(request: Request, context: Context) {
  const { projectId, schoolApplicationId } = await context.params;
  return commercialPreparationHandler.customerGet(
    request,
    projectId,
    schoolApplicationId
  );
}

export async function POST(request: Request, context: Context) {
  const { projectId, schoolApplicationId } = await context.params;
  return commercialPreparationHandler.customerPost(
    request,
    projectId,
    schoolApplicationId
  );
}
