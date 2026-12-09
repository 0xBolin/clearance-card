---
name: clearance-card
description: Use when a person gives an agent one job and a budget, and the payment for that job should go through a Clearance Card that the seller can check onchain.
---

# Clearance Card

You are the person's existing agent. This skill does not replace you. It tells you how to pay for one job through a Clearance Card.

A Clearance Card is an onchain payment permission for one job. It has a spending cap, an expiry, and a list of allowed payees. Each successful payment records a settlement id. The same settlement id cannot be paid twice. Only the card holder can pay from the card.

Contract on Ethereum Sepolia:
0x45049C0988934284c16C9576486E6bb1DED2ACd3

## Steps

1. Read the job and the budget from the person. If either is missing, ask. Do not invent a budget.
2. Find the seller and get a quote. If you cannot get a quote, say so. If the quote is above the budget, stop and tell the person.
3. Use a card held by the signing wallet, whose allowlist includes that seller. If there is no such card, say so. Do not pay the seller directly from the wallet.
4. Make one settlement id for this job, for example keccak256 of the job text. Reuse that same id if the payment is retried. Do not make a new id to pay the same job again.
5. Call checkPay(cardId, holder, seller, amount, settlementId). If it is not allowed, report the reason and stop.
6. Call pay(cardId, seller, amount, settlementId). The holder's wallet signs. Never ask for a private key or seed phrase.
7. After it confirms, read getSettlement(settlementId). Report the settlement id and the transaction hash to the person.
8. The seller can call getSettlement(settlementId) too, and should deliver only when it exists. This contract does not hold the payment until delivery.

## Do not

- Do not pay a payee that is not on the card's allowlist.
- Do not retry with a new settlement id.
- Do not treat a BNB Chain .ai Agent ID as enough to open a verified card on Sepolia.
