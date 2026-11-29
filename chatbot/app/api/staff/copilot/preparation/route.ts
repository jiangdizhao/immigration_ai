import { commercialPreparationHandler } from "@/lib/school-commercial/preparation/runtime";

export function GET(request: Request) {
  return commercialPreparationHandler.workerGet(request);
}

export function POST(request: Request) {
  return commercialPreparationHandler.workerPost(request);
}
