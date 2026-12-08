// The body of the login. The ValidationPipe refuses a body with another key (400). The lengths
// count UTF-16 units (a pattern without the flag u), so a long text is refused before any other
// work.
import { IsObject, IsOptional, IsString, Matches } from 'class-validator';

export class LoginDto {
  // 1 to 30 units. parseLogin of @prb/accounts then checks the form.
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  login!: string;

  // 1 to 512 units. The route then refuses more than 128 code points in NFC.
  @IsString()
  @Matches(/^[\s\S]{1,512}$/)
  password!: string;

  // The solution of a challenge ({ challenge, nonce }), when the gate asks for one (owner answer
  // Q16). Only the type is checked here: the adapter checks the form (428, not 400).
  @IsOptional()
  @IsObject()
  botCheck?: unknown;
}
