package com.yeoginamgim.block.dto;

import java.util.UUID;

import jakarta.validation.constraints.NotNull;

/** 공개 쪽지의 작성자는 익명이므로 회원 ID 대신 쪽지로 차단 대상을 지정한다. */
public record BlockRequest(@NotNull UUID noteId) {}
