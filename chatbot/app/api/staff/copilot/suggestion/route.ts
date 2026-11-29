import { commercialPreparationHandler } from "@/lib/school-commercial/preparation/runtime";

export function POST(request: Request) {
  return commercialPreparationHandler.suggestionPost(request);
}
