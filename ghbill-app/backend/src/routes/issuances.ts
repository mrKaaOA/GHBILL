import { Router, Request, Response } from "express";
import { getAllIssuances, getIssuance, getCurrentPrice } from "../services/blockchain";

const router = Router();

/** GET /api/issuances — all active issuances across all 3 contracts */
router.get("/", async (_req: Request, res: Response) => {
  const issuances = await getAllIssuances();
  // Serialize bigints to strings for JSON
  res.json(
    issuances.map((iss) => ({
      contract: iss.contract,
      id: String(iss.id),
      ratePerAnnum: String(iss.ratePerAnnum),
      maturityDate: String(iss.maturityDate),
      issuanceDate: String(iss.issuanceDate),
      faceValue: String(iss.faceValue),
      totalSupply: String(iss.totalSupply),
      sold: String(iss.sold),
      active: iss.active,
      currentPrice: String(iss.currentPrice),
    }))
  );
});

/** GET /api/issuances/:contract/:id — single issuance with current price */
router.get("/:contract/:id", async (req: Request, res: Response) => {
  const label = (req.params.contract as string).toUpperCase(); // e.g. ghbill-91 → GHBILL-91
  const idNum = BigInt(req.params.id as string);

  const iss = await getIssuance(label, idNum);
  const price = await getCurrentPrice(label, idNum);

  res.json({
    contract: label,
    id: String(iss.id),
    ratePerAnnum: String(iss.ratePerAnnum),
    maturityDate: String(iss.maturityDate),
    issuanceDate: String(iss.issuanceDate),
    faceValue: String(iss.faceValue),
    totalSupply: String(iss.totalSupply),
    sold: String(iss.sold),
    active: iss.active,
    currentPrice: String(price),
  });
});

export default router;
