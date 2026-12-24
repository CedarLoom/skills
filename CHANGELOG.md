# Changelog

## [0.11.0](https://github.com/CedarLoom/skills/compare/v0.10.0...v0.11.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* four risk levels, low, medium, high and critical ([#119](https://github.com/CedarLoom/skills/issues/119))
* the skills start every CLI on Windows ([#114](https://github.com/CedarLoom/skills/issues/114))

### Features

* four risk levels, low, medium, high and critical ([#119](https://github.com/CedarLoom/skills/issues/119)) ([c86d432](https://github.com/CedarLoom/skills/commit/c86d43275a0b3a4d39051653ddb9ded4c824e550))
* the skills start every CLI on Windows ([#114](https://github.com/CedarLoom/skills/issues/114)) ([268918d](https://github.com/CedarLoom/skills/commit/268918d3e54c4afa814194a52a7670aebf12d078))


### Bug fixes

* **refine:** the CedarLoom reference names the trigger implement ([#118](https://github.com/CedarLoom/skills/issues/118)) ([fd2c41d](https://github.com/CedarLoom/skills/commit/fd2c41d4e4b990e7aa9339fbde04d0956fd3f771))


### Documentation

* a leaner AGENTS.md ([#116](https://github.com/CedarLoom/skills/issues/116)) ([9b783bd](https://github.com/CedarLoom/skills/commit/9b783bdd0356e9b411d0d9f1dca5316a95862241))

## [0.10.0](https://github.com/CedarLoom/skills/compare/v0.9.0...v0.10.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* every skill starts only when the user or a flow step names it ([#107](https://github.com/CedarLoom/skills/issues/107))

### Features

* **catch-up:** a catch-up skill says what a chat is for, where it stands and whether it is still needed ([#105](https://github.com/CedarLoom/skills/issues/105)) ([d5f058a](https://github.com/CedarLoom/skills/commit/d5f058a8e9250e97a18c16e64e82172d77af1ff6))
* every skill starts only when the user or a flow step names it ([#107](https://github.com/CedarLoom/skills/issues/107)) ([8862922](https://github.com/CedarLoom/skills/commit/886292201c44898633ed9cac9bc1c75ed8fbf614))
* **kaizen,revive:** a recurring mistake gets the strongest fix, and a rework keeps the author's credit ([#111](https://github.com/CedarLoom/skills/issues/111)) ([ef8f4b4](https://github.com/CedarLoom/skills/commit/ef8f4b4ddf1fd05179706d3e87a47c6c96b2862d))
* **refine:** refining or filing a ticket also sets its risk class as a label ([#100](https://github.com/CedarLoom/skills/issues/100)) ([55df48e](https://github.com/CedarLoom/skills/commit/55df48edab81ce727072b616aa041397d1224465))
* **revive:** a skill checks old pull requests for need, then updates them or says why not ([#106](https://github.com/CedarLoom/skills/issues/106)) ([eff1f8d](https://github.com/CedarLoom/skills/commit/eff1f8d7b4b750bd876bd1c639302aece2205fcc))
* **second-opinion:** a skill asks models of several vendors one question and compares the answers ([#108](https://github.com/CedarLoom/skills/issues/108)) ([54e4d34](https://github.com/CedarLoom/skills/commit/54e4d3403c2690ef8ef86eedc055f5b6e8b709b2))
* the skills run on Windows ([#112](https://github.com/CedarLoom/skills/issues/112)) ([2eb930b](https://github.com/CedarLoom/skills/commit/2eb930be698c4da4ee9a7162b694198e86d5d44c))


### Bug fixes

* **refine:** label writes refuse stale Azure tags, create no GitLab label and need a known tracker ([#110](https://github.com/CedarLoom/skills/issues/110)) ([de33710](https://github.com/CedarLoom/skills/commit/de33710bd94de2851bb577e10ee151ffa3f57282))
* **shape:** the skill says that pros and cons are lists of short texts ([#113](https://github.com/CedarLoom/skills/issues/113)) ([f1d5ff4](https://github.com/CedarLoom/skills/commit/f1d5ff49ee701cbdcccc6c26391400a2783fde35))
* skills ask CedarLoom for model roles and agent notes ([#115](https://github.com/CedarLoom/skills/issues/115)) ([5c30fa6](https://github.com/CedarLoom/skills/commit/5c30fa64ca06f28736e8e3ba0855313a11b544e1))
* the skills check the CedarLoom fields they read, not one contract number ([#98](https://github.com/CedarLoom/skills/issues/98)) ([7f6c6e0](https://github.com/CedarLoom/skills/commit/7f6c6e04ae907e0021cded11b4ec6daf65fb344c))


### Documentation

* the README says that Windows is not supported yet ([#109](https://github.com/CedarLoom/skills/issues/109)) ([1618064](https://github.com/CedarLoom/skills/commit/16180640e30f6f0874a2fbe7a6fb23f6c887447e))

## [0.9.0](https://github.com/CedarLoom/skills/compare/v0.8.0...v0.9.0) (2026-12-22)


### ⚠ BREAKING CHANGES

* take the Jira key's number, keep each rule once and drop unread outputs ([#92](https://github.com/CedarLoom/skills/issues/92))
* **shape:** the skill reads no config file ([#81](https://github.com/CedarLoom/skills/issues/81))

### Features

* **maintain:** a forge category audits a repository's or owner's forge setup and writes approved changes as code ([#84](https://github.com/CedarLoom/skills/issues/84)) ([aecbaf4](https://github.com/CedarLoom/skills/commit/aecbaf4d2d1d7fd3ec6ffa43668e59d9f46bb97b))


### Bug fixes

* read JSON contract 7 ([#91](https://github.com/CedarLoom/skills/issues/91)) ([8d26183](https://github.com/CedarLoom/skills/commit/8d26183be50f494b78be7e58326418f78528d0f7))
* take the Jira key's number, keep each rule once and drop unread outputs ([#92](https://github.com/CedarLoom/skills/issues/92)) ([4bb1007](https://github.com/CedarLoom/skills/commit/4bb1007b839560466e77967469d94961c1d1c530))


### Refactoring

* **shape:** the skill reads no config file ([#81](https://github.com/CedarLoom/skills/issues/81)) ([9eb8fc8](https://github.com/CedarLoom/skills/commit/9eb8fc85b25cace6c828e40a9f1a80dc5cea86bb))

## [0.8.0](https://github.com/CedarLoom/skills/compare/v0.7.0...v0.8.0) (2026-12-21)


### ⚠ BREAKING CHANGES

* **kaizen:** mishap add takes --date and --once, and the package drops its JavaScript API ([#77](https://github.com/CedarLoom/skills/issues/77))

### Features

* **kaizen:** mishap add takes --date and --once, and the package drops its JavaScript API ([#77](https://github.com/CedarLoom/skills/issues/77)) ([bf1fdca](https://github.com/CedarLoom/skills/commit/bf1fdcad2431a2c3a6d005f4189b452a4108d4e5))
* **maintain:** a review mode judges every file and feature of one or more repositories ([#72](https://github.com/CedarLoom/skills/issues/72)) ([01908b0](https://github.com/CedarLoom/skills/commit/01908b058c590536fcf48b23e4676e726be7daf6))
* **package:** ship each skill script compiled to .mjs so a copy under node_modules runs in place ([#82](https://github.com/CedarLoom/skills/issues/82)) ([2ca8790](https://github.com/CedarLoom/skills/commit/2ca8790a5b6af9bdfcd56139cead1ee87a3463d2))
* **restructure:** a skill plans and runs a codebase restructure to a layered target ([#71](https://github.com/CedarLoom/skills/issues/71)) ([39240f4](https://github.com/CedarLoom/skills/commit/39240f42fffb503fa966e0583d540a708659c97b))


### Bug fixes

* refuse a lower contract major in a test, and name labels by their settings ([#75](https://github.com/CedarLoom/skills/issues/75)) ([347a16b](https://github.com/CedarLoom/skills/commit/347a16b71c20b0ffac0c33d4ab6402f61b870a51))
* the skills read JSON contract 6, a test fails when the pinned CLI prints another major, and the CedarLoom notes name current labels and keys ([#74](https://github.com/CedarLoom/skills/issues/74)) ([6de54be](https://github.com/CedarLoom/skills/commit/6de54be12fd4e9be1c81e7945a10cc5b2e678b65))

## [0.7.0](https://github.com/CedarLoom/skills/compare/v0.6.3...v0.7.0) (2026-12-19)


### Features

* **refine:** tickets aim for one pull request, and splitting is its own refine split mode ([#67](https://github.com/CedarLoom/skills/issues/67)) ([052f740](https://github.com/CedarLoom/skills/commit/052f740f051192f03c6b5cb328251b62160b02dc))

## [0.6.3](https://github.com/CedarLoom/skills/compare/v0.6.2...v0.6.3) (2026-12-18)


### Documentation

* write down the CI deviations from the shared checklist ([#62](https://github.com/CedarLoom/skills/issues/62)) ([877fca7](https://github.com/CedarLoom/skills/commit/877fca7a9431f4f9da4bd2c08cd7b4a588d5015a))

## [0.6.2](https://github.com/CedarLoom/skills/compare/v0.6.1...v0.6.2) (2026-12-18)


### Bug fixes

* **detect:** read cedarloom capabilities of contract majors 2 and 3 ([#58](https://github.com/CedarLoom/skills/issues/58)) ([72f7dc6](https://github.com/CedarLoom/skills/commit/72f7dc6391f0e38fb036a4d37a65637d18355f01))

## [0.6.1](https://github.com/CedarLoom/skills/compare/v0.6.0...v0.6.1) (2026-12-18)


### Documentation

* **readme:** keep the README to install and a quick start, and move skills, packaging and helpers to docs ([#55](https://github.com/CedarLoom/skills/issues/55)) ([85f0588](https://github.com/CedarLoom/skills/commit/85f05883ce851feebba52c8a67565f613c73ad55))

## [0.6.0](https://github.com/CedarLoom/skills/compare/v0.5.0...v0.6.0) (2026-12-18)


### Features

* **detect:** say why a capabilities output is refused, and refuse a newer contract major ([#54](https://github.com/CedarLoom/skills/issues/54)) ([d7ede81](https://github.com/CedarLoom/skills/commit/d7ede812179e4a51a30724ac2cbbf601643896e2))


### Bug fixes

* **audit:** measure root skills/ folders, and correct texts the code contradicts ([#38](https://github.com/CedarLoom/skills/issues/38)) ([64733a7](https://github.com/CedarLoom/skills/commit/64733a7e73e0be19b3d9cec2051d206fdf81c4ad))
* **backlog:** run refine's ready check, from one shared copy ([#48](https://github.com/CedarLoom/skills/issues/48)) ([221547e](https://github.com/CedarLoom/skills/commit/221547e638a353b42c5d5a529f20ae76e88e4333))
* **detect:** read the features of cedarloom capabilities as the switches the CLI prints ([#50](https://github.com/CedarLoom/skills/issues/50)) ([634817e](https://github.com/CedarLoom/skills/commit/634817ec41d5ce96431562236d80149959501cd9))
* keep a skill's local folder out of git with one helper ([#49](https://github.com/CedarLoom/skills/issues/49)) ([afa6c75](https://github.com/CedarLoom/skills/commit/afa6c75f805bc58a2f72eb70239717f3505fb8b4))
* **maintain:** let the approved changes be made with Edit and Write ([#47](https://github.com/CedarLoom/skills/issues/47)) ([3dc485c](https://github.com/CedarLoom/skills/commit/3dc485c0296197681fcec14319fc9071a50632b4))


### Performance

* **maintain:** read the knowledge base with one git ls-tree and one hash per file ([#46](https://github.com/CedarLoom/skills/issues/46)) ([801b99d](https://github.com/CedarLoom/skills/commit/801b99de3da8c3b44a2e01ee643185bcd8b0e88f))
* **scout:** open only the files an item can come from ([#45](https://github.com/CedarLoom/skills/issues/45)) ([55d2949](https://github.com/CedarLoom/skills/commit/55d29495d603b22879425d9618568c217e1b5e80))


### Documentation

* **readme:** final pass docs: list every skill and the package's path exports ([#51](https://github.com/CedarLoom/skills/issues/51)) ([167554c](https://github.com/CedarLoom/skills/commit/167554cb2a2a28a04b31d3863e54cf414d0f5b07))

## [0.5.0](https://github.com/CedarLoom/skills/compare/v0.4.0...v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* rename the root plugin from skills to cedarloom-skills ([#36](https://github.com/CedarLoom/skills/issues/36))

### Features

* rename the root plugin from skills to cedarloom-skills ([#36](https://github.com/CedarLoom/skills/issues/36)) ([002b594](https://github.com/CedarLoom/skills/commit/002b5943259cfb0b39021caa6df7d7f8299e0d00))

## [0.4.0](https://github.com/CedarLoom/skills/compare/v0.3.0...v0.4.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* rename the root plugin from cl to skills ([#34](https://github.com/CedarLoom/skills/issues/34))

### Features

* rename the root plugin from cl to skills ([#34](https://github.com/CedarLoom/skills/issues/34)) ([dbc146d](https://github.com/CedarLoom/skills/commit/dbc146d4cae36ef381cf95ee18dd55bae12bb78e))

## [0.3.0](https://github.com/CedarLoom/skills/compare/v0.2.0...v0.3.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* rename the root plugin from cedarloom-skills to cl ([#33](https://github.com/CedarLoom/skills/issues/33))
* ship every skill in one cedarloom-skills plugin at the repository root ([#32](https://github.com/CedarLoom/skills/issues/32))

### Features

* rename the root plugin from cedarloom-skills to cl ([#33](https://github.com/CedarLoom/skills/issues/33)) ([ade58a8](https://github.com/CedarLoom/skills/commit/ade58a88afd76f8febcd3b4927fab11d18b3252b))
* **shape:** replace docket with configurable goal-planning skill ([#30](https://github.com/CedarLoom/skills/issues/30)) ([fa6ac12](https://github.com/CedarLoom/skills/commit/fa6ac127c33706775307c0047539daecb42b3903))
* ship every skill in one cedarloom-skills plugin at the repository root ([#32](https://github.com/CedarLoom/skills/issues/32)) ([5b73b31](https://github.com/CedarLoom/skills/commit/5b73b31b515488dd216c3d60aef049ba39456c18))


### Documentation

* add the Sponsor badge to the README ([#29](https://github.com/CedarLoom/skills/issues/29)) ([4edf4d5](https://github.com/CedarLoom/skills/commit/4edf4d56e2f7b69e612d3d967db2beccb9019041))

## [0.2.0](https://github.com/CedarLoom/skills/compare/v0.1.1...v0.2.0) (2026-12-17)


### Features

* **docket:** ask open decisions in one bulk text from a template ([#26](https://github.com/CedarLoom/skills/issues/26)) ([de89068](https://github.com/CedarLoom/skills/commit/de890682daec37b76b0a2e4ec4f42381702ff6a2))

## [0.1.1](https://github.com/CedarLoom/skills/compare/v0.1.0...v0.1.1) (2026-12-16)


### Bug fixes

* **ci:** remove Docker Hub pulls from checks workflow ([#24](https://github.com/CedarLoom/skills/issues/24)) ([2325080](https://github.com/CedarLoom/skills/commit/23250808eeddd3508fb48e4abbc4782314e2748a))

## 0.1.0 (2026-12-16)


### Features

* **audit:** port audit skill, token-budget.mts and generic instruction linter ([#15](https://github.com/CedarLoom/skills/issues/15)) ([36c6709](https://github.com/CedarLoom/skills/commit/36c6709edf1db224bbacb00f474e97c565ec2259))
* **backlog:** port backlog skill with standalone tracker core ([#21](https://github.com/CedarLoom/skills/issues/21)) ([17f94b8](https://github.com/CedarLoom/skills/commit/17f94b890341bd8dfc82c96ca73f435eeb1b58fa))
* **kaizen:** port kaizen skill, standalone mishap log and mishap hook ([#16](https://github.com/CedarLoom/skills/issues/16)) ([15d36af](https://github.com/CedarLoom/skills/commit/15d36af274afbad6c1ff6d28e6fac5ccc13dc622))
* **maintain:** port maintain skill and knowledge.mts to CedarLoom/skills ([#19](https://github.com/CedarLoom/skills/issues/19)) ([0df473c](https://github.com/CedarLoom/skills/commit/0df473c6da94886afe993f28ec82eb3bf788d169))
* **refine:** add /refine single-ticket refinement skill ([#20](https://github.com/CedarLoom/skills/issues/20)) ([63cac6e](https://github.com/CedarLoom/skills/commit/63cac6e1fdf58a926949e1d15d898932c95670a3))
* **repo:** scaffold CedarLoom/skills manifests, shared helpers, CI and release workflow ([#12](https://github.com/CedarLoom/skills/issues/12)) ([c72b913](https://github.com/CedarLoom/skills/commit/c72b913a6602758acea5c788400122952d9dd450))
* **research:** port research skill to CedarLoom/skills ([#13](https://github.com/CedarLoom/skills/issues/13)) ([a1a0934](https://github.com/CedarLoom/skills/commit/a1a0934d647c1b2f4ab35a6d34c1172d0c75edd9))
* **scout:** port scout skill to CedarLoom/skills ([#17](https://github.com/CedarLoom/skills/issues/17)) ([8f199aa](https://github.com/CedarLoom/skills/commit/8f199aae4a265f27ef396936c82e72441f1714db))
* **spec:** port spec skill and canonical risk-class rules reference ([#14](https://github.com/CedarLoom/skills/issues/14)) ([090f64f](https://github.com/CedarLoom/skills/commit/090f64faf49018eee34d80a742641e340c40c89f))


### Documentation

* **readme:** add Acknowledgements section ([#11](https://github.com/CedarLoom/skills/issues/11)) ([f6ea587](https://github.com/CedarLoom/skills/commit/f6ea587fb2313e7994cc7a4f2bcc368c949d08ea))
