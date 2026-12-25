-- Reconocimiento facial: foto de referencia (con consentimiento) y resultado
-- de comparar cada foto de marcación. Una diferencia nunca bloquea el marcaje.
CREATE TYPE "FaceStatus" AS ENUM ('MATCH', 'MISMATCH', 'NO_FACE');

ALTER TABLE "User" ADD COLUMN "facePhotoUrl" TEXT,
ADD COLUMN "facePhotoPublicId" TEXT,
ADD COLUMN "facePhotoAt" TIMESTAMP(3),
ADD COLUMN "faceConsentAt" TIMESTAMP(3),
ADD COLUMN "faceConsentBy" INTEGER;

ALTER TABLE "AttendanceSession" ADD COLUMN "faceStatus" "FaceStatus",
ADD COLUMN "faceScore" DOUBLE PRECISION,
ADD COLUMN "clockOutFaceStatus" "FaceStatus",
ADD COLUMN "clockOutFaceScore" DOUBLE PRECISION;
