import { IsString, MaxLength, MinLength } from 'class-validator';

export class ConfigureClinicalOneCredentialsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  clientId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  clientSecret!: string;
}
