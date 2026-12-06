'use strict';

/**
 * Which reader reads KYC photos. The in-house reader is the default and needs nothing:
 * no key, no network, nothing leaves VAAYU. The cloud reader is used only when someone
 * deliberately sets BOTH ANTHROPIC_API_KEY and VAAYU_KYC_AI_READER=on.
 */

const { ClaudeVisionDocumentReader } = require('./kycDocumentReader');
const { LocalOcrDocumentReader } = require('./kycLocalReader');

class ChosenReader {
  constructor({ env = process.env, cloud = new ClaudeVisionDocumentReader({ env }), local = new LocalOcrDocumentReader({ env }) } = {}) {
    this.cloud = cloud;
    this.local = local;
  }

  get active() { return this.cloud.configured ? this.cloud : this.local; }
  get configured() { return Boolean(this.active.configured); }
  get name() { return this.active === this.cloud ? 'CLAUDE_VISION' : 'LOCAL'; }
  read(args) { return this.active.read(args); }
}

module.exports = { ChosenReader, documentReader: new ChosenReader() };
