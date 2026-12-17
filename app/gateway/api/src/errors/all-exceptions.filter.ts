import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { messagePage } from '../login/login-page.js';
import { describeError } from './describe-error.js';

/** Logs every unhandled error as one line without a stack trace and answers with a plain error. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: Pick<Logger, 'error' | 'warn'> = new Logger('Request')) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    const where = `${req.method} ${req.originalUrl.split('?')[0]}`;
    if (exception instanceof HttpException && exception.getStatus() < 500) {
      if (!res.headersSent) res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    this.logger.error(`${where} failed with ${status}: ${describeError(exception)}`);
    if (res.headersSent) {
      res.end();
      return;
    }
    if (req.accepts(['json', 'html']) === 'html') {
      res.status(status).type('html').send(messagePage('Something went wrong', 'The gateway could not finish this request. Try again later; the error is recorded in the gateway log.'));
    } else {
      res.status(status).json({ statusCode: status, message: 'Internal server error' });
    }
  }
}
