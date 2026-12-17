package com.skatehub.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.skatehub.service.training.*;
import com.skatehub.service.MemberIdentityService;
import com.skatehub.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/user/training-guidance")
@RequiredArgsConstructor
public class TrainingGuidanceController {
    private final MemberIdentityService identity;
    private final TrainingGuidanceService service;
    private final GuidanceContentService content;
    private final GuidanceAiService ai;
    @GetMapping("/templates") public ApiResponse<?> templates() { return ApiResponse.success(content.templates(false)); }
    @GetMapping("/templates/{id}") public ApiResponse<?> template(@PathVariable String id,@RequestParam(required=false) Long version) {return ApiResponse.success(content.template(id,version,false));}
    @PostMapping("/plans/preview") public ApiResponse<?> preview(@RequestBody ObjectNode b) {return ApiResponse.success(service.preview(b));}
    @PostMapping("/plans") public ApiResponse<?> create(@RequestBody ObjectNode b) {return ApiResponse.success(service.create(identity.current(),b));}
    @GetMapping("/current") public ObjectNode current() {return GuidanceJson.obj("code",200,"message","success","data",service.current(identity.current()));}
    @GetMapping("/plans") public ApiResponse<?> history(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size) {return ApiResponse.success(service.history(identity.current(),page,size));}
    @GetMapping("/plans/{id}") public ApiResponse<?> plan(@PathVariable long id) {return ApiResponse.success(service.plan(identity.current(),id));}
    @GetMapping("/plans/{id}/today") public ApiResponse<?> today(@PathVariable long id,@RequestParam(required=false) LocalDate date) {return ApiResponse.success(service.todayView(identity.current(),id,date==null?service.today():date));}
    @GetMapping("/plans/{id}/tasks/{instanceId}") public ApiResponse<?> task(@PathVariable long id,@PathVariable String instanceId) {return ApiResponse.success(service.task(identity.current(),id,instanceId));}
    @PostMapping("/plans/{id}/feedback") public ApiResponse<?> feedback(@PathVariable long id,@RequestBody ObjectNode b) {return ApiResponse.success(service.feedback(identity.current(),id,b));}
    @GetMapping("/plans/{id}/records") public ApiResponse<?> records(@PathVariable long id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size) {return ApiResponse.success(service.records(identity.current(),id,page,size));}
    @GetMapping("/plans/{id}/records/{recordId}") public ApiResponse<?> record(@PathVariable long id,@PathVariable String recordId) {return ApiResponse.success(service.record(identity.current(),id,recordId));}
    @GetMapping("/plans/{id}/statistics") public ApiResponse<?> stats(@PathVariable long id) {return ApiResponse.success(service.statistics(identity.current(),id));}
    @GetMapping("/plans/{id}/suggestions") public ApiResponse<?> suggestions(@PathVariable long id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size) {return ApiResponse.success(service.suggestions(identity.current(),id,page,size));}
    @PostMapping("/plans/{id}/suggestions/{suggestionId}/decision") public ApiResponse<?> decision(@PathVariable long id,@PathVariable String suggestionId,@RequestBody ObjectNode b) {return ApiResponse.success(service.decision(identity.current(),id,suggestionId,b));}
    @PostMapping("/plans/{id}/state") public ApiResponse<?> state(@PathVariable long id,@RequestBody ObjectNode b) {return ApiResponse.success(service.state(identity.current(),id,b));}
    @GetMapping("/plans/{id}/adjustments") public ApiResponse<?> adjustments(@PathVariable long id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size) {return ApiResponse.success(service.adjustments(identity.current(),id,page,size));}
    @PostMapping("/plans/{id}/ai-context") public ApiResponse<?> context(@PathVariable long id,@RequestBody ObjectNode b) {return ApiResponse.success(service.aiContext(identity.current(),id,b));}
    @PostMapping("/plans/{id}/ai-explain") public ApiResponse<?> explain(@PathVariable long id,@RequestBody ObjectNode b) {return ApiResponse.success(ai.explain(identity.current(),id,b));}
}
