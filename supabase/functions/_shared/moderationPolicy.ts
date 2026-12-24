// Provider scores are risk signals, not calibrated probabilities of safety.
export function automaticModerationPass(value: unknown): boolean {
 if (!value || typeof value!=='object') return false;
 const r=value as {flagged?: unknown;category_scores?: unknown;categories?: unknown};
 if(r.flagged!==false || !r.category_scores || typeof r.category_scores!=='object' || Array.isArray(r.category_scores) || !r.categories || typeof r.categories!=='object') return false;
 const scores=r.category_scores as Record<string,unknown>, categories=r.categories as Record<string,unknown>;
 const keys=Object.keys(scores);
 return keys.length>0 && Object.keys(categories).length===keys.length && keys.every(key=> categories[key]===false && typeof scores[key]==='number' && Number.isFinite(scores[key]) && (scores[key] as number)>=0 && (scores[key] as number)<=0.05);
}
