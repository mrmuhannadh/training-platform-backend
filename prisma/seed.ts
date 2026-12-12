import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  for (const name of ["Engineering", "HR", "Support", "Operations"]) {
    await prisma.department.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  for (const name of [
    "Software Engineer",
    "QA Engineer",
    "Support Engineer",
    "HR",
    "Team Lead",
  ]) {
    await prisma.jobRole.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  const email = process.env.SEED_ADMIN_EMAIL || "leader@company.com";
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      fullName: "Team Leader",
      email,
      employeeId: "EMP-0001",
      passwordHash: await bcrypt.hash(
        process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!",
        10,
      ),
      role: "TEAM_LEADER",
      status: "ACTIVE",
    },
  });
  console.log("Seeded. Login:", email);
}

main().finally(() => prisma.$disconnect());
