import baseline from "./requirements-baseline.json";

export type RequirementParameters = typeof baseline.parameters & {
  englishCheckedThrough: string;
  fundsCheckedThrough: string;
};
export const baselineParameters: RequirementParameters = {
  ...baseline.parameters,
  englishCheckedThrough: baseline.reviewedOn,
  fundsCheckedThrough: baseline.reviewedOn,
};
