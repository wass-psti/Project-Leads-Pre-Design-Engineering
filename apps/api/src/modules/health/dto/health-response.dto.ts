import { ApiProperty } from "@nestjs/swagger";
import type { HealthResponse } from "@plpde/contracts";

export class HealthResponseDto implements HealthResponse {
  @ApiProperty({ enum: ["ok"], example: "ok" })
  status!: "ok";

  @ApiProperty({ example: "project-leads-api" })
  service!: string;

  @ApiProperty({
    format: "date-time",
    example: "2026-12-07T02:00:00.000Z"
  })
  timestamp!: string;
}
